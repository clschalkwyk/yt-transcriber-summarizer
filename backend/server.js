const express = require('express');
const axios = require('axios');
const cors = require('cors');
const { exec } = require('child_process');
const fs = require('fs').promises;
const path = require('path');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3000;

// OpenRouter configuration
const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1';
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;

// Middleware
app.use(cors());
app.use(express.json());

// Health check endpoint
app.get('/', (req, res) => {
  res.json({ 
    message: 'YouTube Transcript Extractor API',
    version: '1.0.0',
    status: 'running',
    timestamp: new Date().toISOString()
  });
});

// Main transcript extraction endpoint
app.post('/extract-transcript', async (req, res) => {
  console.log('📹 New transcript extraction request');
  
  try {
    const { url } = req.body;
    
    if (!url) {
      return res.json({ success: false, error: 'URL is required' });
    }

    console.log('🔗 Processing URL:', url);
    
    // Extract video ID from URL
    const videoId = extractVideoId(url);
    if (!videoId) {
      console.log('❌ Invalid YouTube URL');
      return res.json({ success: false, error: 'Invalid YouTube URL' });
    }

    console.log('🎬 Video ID:', videoId);
    console.log('📜 Fetching transcript...');

    // Get transcript using yt-dlp
    let fullText = '';
    
    try {
      console.log('📜 Extracting transcript using yt-dlp...');
      fullText = await extractTranscriptWithYtDlp(videoId);
      
      if (fullText && fullText.length > 0) {
        console.log(`📝 Transcript extracted successfully!`);
        console.log(`📝 Transcript length: ${fullText.length} characters`);
        console.log(`📝 First 200 chars: "${fullText.substring(0, 200)}..."`);
      } else {
        console.log('⚠️ Empty transcript returned from yt-dlp');
        fullText = `[Transcript not available] This video may not have captions enabled, or the video may be restricted. Please try again later or contact the video creator to enable captions.`;
        console.log('📝 Using fallback message for empty transcript');
      }
    } catch (transcriptError) {
      console.error('⚠️ yt-dlp transcript extraction failed:', transcriptError.message);
      fullText = `[Transcript extraction failed] Unable to retrieve transcript for video "${videoId}". Error: ${transcriptError.message}. This may be due to YouTube restrictions, disabled captions, or temporary API issues.`;
      console.log('📝 Using error fallback message for transcript');
    }

    // Generate summary if OpenRouter is configured
    let summary = 'Summary not available - OpenRouter API key not configured';
    let savedFilename = null;
    if (OPENROUTER_API_KEY) {
      console.log('🤖 Generating AI summary via OpenRouter...');
      console.log(fullText)
      const summaryResult = await summarizeText(fullText);
      
      // Handle both old string format and new object format for backward compatibility
      if (typeof summaryResult === 'object' && summaryResult.summary) {
        summary = summaryResult.summary;
        // Save the summary as Markdown file
        savedFilename = await saveSummaryAsMarkdown(summaryResult.filename, summaryResult.summary, videoId);
      } else {
        // Fallback for old format or error cases
        summary = summaryResult;
      }
      
      console.log('✨ Summary generated');
    } else {
      console.log('⚠️ OpenRouter API key not found - skipping summary');
    }

    console.log('✅ Request completed successfully');

    res.json({
      success: true,
      videoId: videoId,
      transcript: fullText,
      summary: summary,
      savedFilename: savedFilename,
      metadata: {
        transcriptLength: fullText.length,
        wordCount: fullText.split(' ').length,
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error('❌ Error processing request:', error.message);
    
    // Handle specific YouTube transcript errors
    if (error.message.includes('Transcript is disabled')) {
      return res.json({ 
        success: false, 
        error: 'Transcript is disabled for this video' 
      });
    }
    
    if (error.message.includes('No transcript found')) {
      return res.json({ 
        success: false, 
        error: 'No transcript available for this video' 
      });
    }

    res.json({ success: false, error: error.message });
  }
});

function extractVideoId(url) {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\n?#]+)/,
    /youtube\.com\/watch\?.*v=([^&\n?#]+)/
  ];
  
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  
  return null;
}

// Helper function to extract transcript using yt-dlp
async function extractTranscriptWithYtDlp(videoId) {
  return new Promise((resolve, reject) => {
    const tempDir = path.join(__dirname, 'temp');
    const command = `cd "${tempDir}" && yt-dlp --no-check-certificate --write-auto-subs --skip-download --sub-langs "en" --sub-format "vtt" "https://www.youtube.com/watch?v=${videoId}"`;
    
    // Create temp directory if it doesn't exist
    fs.mkdir(tempDir, { recursive: true }).then(() => {
      exec(command, async (error, stdout, stderr) => {
        try {
          if (error) {
            console.error('yt-dlp error:', error.message);
            reject(new Error(`yt-dlp failed: ${error.message}`));
            return;
          }

          // Find the VTT file that was created
          const files = await fs.readdir(tempDir);
          const vttFile = files.find(file => file.endsWith('.en.vtt') && file.includes(videoId));
          
          if (!vttFile) {
            reject(new Error('No English subtitles found for this video'));
            return;
          }

          // Read and parse the VTT file
          const vttPath = path.join(tempDir, vttFile);
          const vttContent = await fs.readFile(vttPath, 'utf-8');
          const transcript = parseVttContent(vttContent);

          // Clean up the VTT file
          await fs.unlink(vttPath);

          resolve(transcript);
        } catch (parseError) {
          console.error('Error processing VTT file:', parseError.message);
          reject(new Error(`Failed to process transcript: ${parseError.message}`));
        }
      });
    }).catch(reject);
  });
}

// Helper function to parse VTT content and extract clean text
function parseVttContent(vttContent) {
  const lines = vttContent.split('\n');
  const textLines = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    
    // Skip empty lines, WEBVTT header, and timestamp lines
    if (!line || line.startsWith('WEBVTT') || line.includes('Kind:') || line.includes('Language:') || line.includes('-->')) {
      continue;
    }
    
    // Skip lines that look like timestamps (contain only numbers, colons, and dots)
    if (/^[\d:.]+$/.test(line)) {
      continue;
    }
    
    // Clean the line by removing VTT timing tags
    let cleanLine = line.replace(/<[^>]*>/g, '').trim();
    
    // Remove align and position attributes
    cleanLine = cleanLine.replace(/align:start position:\d+%/g, '').trim();
    
    if (cleanLine && !textLines.includes(cleanLine)) {
      textLines.push(cleanLine);
    }
  }
  
  return textLines.join(' ');
}

async function summarizeText(text) {
  try {
    // Truncate if too long (token limits)
    if (text.length > 12000) {
      text = text.substring(0, 12000) + '...';
    }

    const response = await axios.post(`${OPENROUTER_API_BASE}/chat/completions`, {
      // model: "openai/gpt-3.5-turbo",
      // model: "z-ai/glm-4.5-air:free",
      // model: "google/gemini-2.0-flash-exp:free",
      model: "mistralai/devstral-small-2505",
      messages: [{
        role: "user",
        content: `
        You are a **Learning Extractor**, not just a summarizer.  
Your job is to turn raw transcripts into structured, reusable knowledge.  
You must separate **recap** from **transferable insights**, and emphasize rules, frameworks, and strategies that survive outside the video context.

Format EXACTLY:

FILENAME: [descriptive slug, no extension]

SUMMARY (What the speaker said):
- [3–10 bullet points with only the video’s claims, arguments, or steps]
- [Be faithful: no rewording into advice]

LEARNING NOTES (How to use this knowledge):
- [2–10 insights reframed as lessons, frameworks, or mental models]
- [Each must be phrased as a reusable pattern, e.g. "If X, then Y", "Avoid A by doing B", "Framework: 3 steps to achieve Z"]
- [Highlight general principles, not video-specific anecdotes]

ADVANCED TAKEAWAYS (Optional deeper synthesis):
- [Abstract the core idea into 1–3 transferable concepts: e.g. “This is really about opportunity cost” or “This is a feedback loop model”]
- [Connect to other known frameworks if obvious, e.g. Pareto, antifragility, compounding, systems thinking]

The following is the transcript text:

${text}`
      }],
      max_tokens: 400,
      temperature: 0.7
    }, {
      headers: {
        'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost:3000',
        'X-Title': 'YouTube Transcript Extractor'
      }
    });

    const fullResponse = response.data.choices[0].message.content;
    
    // Parse the response to extract filename and summary
    const lines = fullResponse.split('\n');
    let filename = '';
    let summary = '';
    let summaryStarted = false;
    
    for (const line of lines) {
      if (line.startsWith('FILENAME:')) {
        filename = line.replace('FILENAME:', '').trim();
      } else if (line.startsWith('SUMMARY:')) {
        summaryStarted = true;
      } else if (summaryStarted) {
        summary += line + '\n';
      }
    }
    
    // Return both filename and summary
    return {
      filename: filename || `youtube-summary-${Date.now()}`,
      summary: summary.trim() || fullResponse
    };
  } catch (error) {
    console.error('OpenRouter API error:', error.response?.data || error.message);
    return `Summary generation failed: ${error.response?.data?.error?.message || error.message}`;
  }
}

// Helper function to save summary as Markdown file
async function saveSummaryAsMarkdown(filename, summary, videoId) {
  try {
    const summariesDir = path.join(__dirname, 'summaries');
    
    // Create summaries directory if it doesn't exist
    await fs.mkdir(summariesDir, { recursive: true });
    
    // Ensure filename ends with .md extension
    const mdFilename = filename.endsWith('.md') ? filename : `${filename}.md`;
    
    // Create full file path
    const filePath = path.join(summariesDir, mdFilename);
    
    // Add metadata to the markdown content
    const timestamp = new Date().toISOString();
    const markdownContent = `# YouTube Video Summary

**Video ID:** ${videoId}  
**Generated:** ${timestamp}  

---

${summary}

---
*Generated by YouTube Transcript Extractor*
`;
    
    // Write the file
    await fs.writeFile(filePath, markdownContent, 'utf-8');
    
    console.log(`💾 Summary saved to: ${mdFilename}`);
    return mdFilename;
  } catch (error) {
    console.error('Error saving summary file:', error.message);
    return null;
  }
}

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Unhandled error:', error);
  res.status(500).json({ 
    success: false, 
    error: 'Internal server error' 
  });
});

app.listen(port, () => {
  console.log('🚀 YouTube Transcript Extractor API');
  console.log(`📡 Server running at http://localhost:${port}`);
  console.log(`🔑 OpenRouter configured: ${OPENROUTER_API_KEY ? 'Yes' : 'No'}`);
  console.log('📋 Endpoints:');
  console.log('   GET  /                    - Health check');
  console.log('   POST /extract-transcript  - Extract transcript');
});