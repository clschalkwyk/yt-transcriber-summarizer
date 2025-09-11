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
    
    // Generate unique job ID and create job folder
    const jobId = generateJobId();
    console.log('🆔 Generated Job ID:', jobId);
    
    let jobDir;
    try {
      jobDir = await createJobFolder(jobId);
    } catch (folderError) {
      console.error('❌ Failed to create job folder:', folderError.message);
      return res.json({ success: false, error: 'Failed to create job folder' });
    }

    // Immediately write initial placeholder files so the job folder isn't empty even if extraction hangs
    try {
      const initialMeta = {
        jobId,
        videoId,
        extractedAt: new Date().toISOString(),
        title: null,
        url,
        thumbnail: null,
        duration: null,
        upload_date: null,
        uploader: null,
        view_count: null,
        status: 'processing'
      };
      await fs.writeFile(path.join(jobDir, 'metadata.json'), JSON.stringify(initialMeta, null, 2), 'utf-8');
      await fs.writeFile(path.join(jobDir, 'transcript.txt'), 'Processing transcript...\n', 'utf-8');
      console.log('📝 Wrote initial placeholder files to job folder');
    } catch (initErr) {
      console.error('⚠️ Failed to write initial placeholder files:', initErr.message);
    }

    console.log('📜 Extracting video data and metadata...');

    // Get both transcript and metadata using yt-dlp
    let fullText = '';
    let metadata = null;
    
    try {
      console.log('📜 Extracting video data using yt-dlp...');
      const videoData = await extractVideoDataWithYtDlp(videoId, url);
      fullText = videoData.transcript;
      metadata = videoData.metadata;
      
      if (fullText && fullText.length > 0) {
        console.log(`📝 Transcript extracted successfully!`);
        console.log(`📝 Transcript length: ${fullText.length} characters`);
        console.log(`📝 First 200 chars: "${fullText.substring(0, 200)}..."`);
      } else {
        console.log('⚠️ Empty transcript returned from yt-dlp');
        fullText = `[Transcript not available] This video may not have captions enabled, or the video may be restricted. Please try again later or contact the video creator to enable captions.`;
        console.log('📝 Using fallback message for empty transcript');
      }

      // Save metadata to job folder
      try {
        await saveMetadataToJob(jobDir, metadata, videoId, jobId);
      } catch (metadataError) {
        console.error('⚠️ Failed to save metadata:', metadataError.message);
      }

      // Save transcript to job folder
      try {
        await saveTranscriptToJob(jobDir, fullText);
      } catch (transcriptSaveError) {
        console.error('⚠️ Failed to save transcript:', transcriptSaveError.message);
      }

      // Download thumbnail if available
      if (metadata && metadata.thumbnail) {
        try {
          await downloadThumbnail(jobDir, metadata.thumbnail);
        } catch (thumbnailError) {
          console.error('⚠️ Failed to download thumbnail:', thumbnailError.message);
        }
      }

    } catch (extractionError) {
      console.error('⚠️ Video data extraction failed:', extractionError.message);
      fullText = `[Video data extraction failed] Unable to retrieve data for video "${videoId}". Error: ${extractionError.message}. This may be due to YouTube restrictions, disabled captions, or temporary API issues.`;
      console.log('📝 Using error fallback message for transcript');
      
      // Create fallback metadata
      metadata = {
        title: `YouTube Video ${videoId}`,
        url: url,
        thumbnail: null,
        duration: null,
        upload_date: null,
        uploader: null,
        view_count: null
      };

      // Still save the fallback data
      try {
        await saveMetadataToJob(jobDir, metadata, videoId, jobId);
        await saveTranscriptToJob(jobDir, fullText);
      } catch (saveError) {
        console.error('⚠️ Failed to save fallback data:', saveError.message);
      }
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
        // Save the summary as Markdown file to job folder
        try {
          savedFilename = await saveSummaryToJob(jobDir, summaryResult.filename, summaryResult.summary, videoId, metadata);
        } catch (summaryError) {
          console.error('⚠️ Failed to save summary:', summaryError.message);
          savedFilename = null;
        }
        
        // Also save to main summaries directory for easy access
        try {
          await saveSummaryAsMarkdown(summaryResult.filename, summaryResult.summary, videoId);
          console.log('💾 Summary also saved to summaries directory');
        } catch (summariesError) {
          console.error('⚠️ Failed to save to summaries directory:', summariesError.message);
        }
      } else {
        // Fallback for old format or error cases
        summary = summaryResult;
        // Try to save with default filename
        try {
          const defaultFilename = `summary-${videoId}-${Date.now()}`;
          savedFilename = await saveSummaryToJob(jobDir, defaultFilename, summary, videoId, metadata);
          
          // Also save to main summaries directory
          await saveSummaryAsMarkdown(defaultFilename, summary, videoId);
          console.log('💾 Fallback summary also saved to summaries directory');
        } catch (summaryError) {
          console.error('⚠️ Failed to save fallback summary:', summaryError.message);
          savedFilename = null;
        }
      }
      
      console.log('✨ Summary generated');
    } else {
      console.log('⚠️ OpenRouter API key not found - skipping summary');
    }

    console.log('✅ Request completed successfully');

    res.json({
      success: true,
      jobId: jobId,
      videoId: videoId,
      transcript: fullText,
      summary: summary,
      savedFilename: savedFilename,
      videoMetadata: metadata,
      jobInfo: {
        jobId: jobId,
        jobFolder: path.basename(jobDir),
        filesCreated: {
          metadata: 'metadata.json',
          transcript: 'transcript.txt',
          summary: savedFilename || null,
          thumbnail: metadata && metadata.thumbnail ? 'thumbnail.*' : null
        }
      },
      processingMetadata: {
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

// Helper function to generate unique job ID
function generateJobId() {
  const timestamp = Date.now();
  const randomStr = Math.random().toString(36).substring(2, 8);
  return `job_${timestamp}_${randomStr}`;
}

// Helper function to extract metadata and transcript using yt-dlp
async function extractVideoDataWithYtDlp(videoId, url) {
  return new Promise((resolve, reject) => {
    const tempDir = path.join(__dirname, 'temp');
    // Enhanced command to extract both metadata and transcript
    const command = `cd "${tempDir}" && yt-dlp --no-check-certificate --write-info-json --write-auto-subs --skip-download --sub-langs "en" --sub-format "vtt" "${url}"`;
    
    // Create temp directory if it doesn't exist
    fs.mkdir(tempDir, { recursive: true }).then(() => {
      // Add timeout to prevent hanging - increased to 3 minutes for longer videos
      console.log('🔧 Executing yt-dlp command with 180s timeout...');
      exec(command, { timeout: 180000 }, (error, stdout, stderr) => {
        // Handle exec errors first
        if (error) {
          console.error('yt-dlp error:', error.message);
          console.error('yt-dlp stderr:', stderr);
          if (error.code === 'ETIMEDOUT') {
            reject(new Error(`yt-dlp timed out after 3 minutes: ${error.message}`));
          } else {
            reject(new Error(`yt-dlp failed: ${error.message}`));
          }
          return;
        }

        // Process files asynchronously but handle Promise resolution properly
        (async () => {
          try {
            console.log('✅ yt-dlp command completed, processing files...');
            
            // Find the files that were created
            const files = await fs.readdir(tempDir);
            const vttFile = files.find(file => file.endsWith('.en.vtt') && file.includes(videoId));
            const infoFile = files.find(file => file.endsWith('.info.json') && file.includes(videoId));
            
            console.log(`📁 Found files: VTT=${!!vttFile}, Info=${!!infoFile}`);
            
            let transcript = '';
            let metadata = null;

            // Extract transcript if VTT file exists
            if (vttFile) {
              console.log('📝 Processing transcript file...');
              const vttPath = path.join(tempDir, vttFile);
              const vttContent = await fs.readFile(vttPath, 'utf-8');
              transcript = parseVttContent(vttContent);
              // Clean up the VTT file
              await fs.unlink(vttPath);
              console.log(`📝 Transcript processed: ${transcript.length} characters`);
            } else {
              console.log('⚠️ No English subtitles found for this video');
              transcript = `[Transcript not available] This video may not have captions enabled, or the video may be restricted.`;
            }

            // Extract metadata if info.json file exists
            if (infoFile) {
              console.log('📋 Processing metadata file...');
              const infoPath = path.join(tempDir, infoFile);
              const infoContent = await fs.readFile(infoPath, 'utf-8');
              const fullMetadata = JSON.parse(infoContent);
              
              // Extract only the metadata we need
              metadata = {
                title: fullMetadata.title || 'Unknown Title',
                url: fullMetadata.original_url || fullMetadata.webpage_url || url,
                thumbnail: fullMetadata.thumbnail || null,
                duration: fullMetadata.duration || null,
                upload_date: fullMetadata.upload_date || null,
                uploader: fullMetadata.uploader || null,
                view_count: fullMetadata.view_count || null
              };
              
              // Clean up the info file
              await fs.unlink(infoPath);
              console.log(`📋 Metadata processed: ${metadata.title}`);
            } else {
              console.log('⚠️ No metadata file found');
              // Fallback metadata
              metadata = {
                title: `YouTube Video ${videoId}`,
                url: url,
                thumbnail: null,
                duration: null,
                upload_date: null,
                uploader: null,
                view_count: null
              };
            }

            console.log('✅ File processing complete, resolving Promise...');
            resolve({ transcript, metadata });
          } catch (parseError) {
            console.error('❌ Error processing yt-dlp output:', parseError.message);
            reject(new Error(`Failed to process video data: ${parseError.message}`));
          }
        })();
      });
    }).catch(reject);
  });
}

// Helper function to create job folder structure
async function createJobFolder(jobId) {
  try {
    const jobsDir = path.join(__dirname, 'jobs');
    const jobDir = path.join(jobsDir, jobId);
    
    // Create jobs directory if it doesn't exist
    await fs.mkdir(jobsDir, { recursive: true });
    // Create specific job directory
    await fs.mkdir(jobDir, { recursive: true });
    
    console.log(`📁 Created job folder: ${jobId}`);
    return jobDir;
  } catch (error) {
    console.error('Error creating job folder:', error.message);
    throw new Error(`Failed to create job folder: ${error.message}`);
  }
}

// Helper function to save metadata as JSON
async function saveMetadataToJob(jobDir, metadata, videoId, jobId) {
  try {
    const metadataPath = path.join(jobDir, 'metadata.json');
    const metadataWithJob = {
      jobId: jobId,
      videoId: videoId,
      extractedAt: new Date().toISOString(),
      ...metadata
    };
    
    await fs.writeFile(metadataPath, JSON.stringify(metadataWithJob, null, 2), 'utf-8');
    console.log(`💾 Metadata saved to: ${path.basename(jobDir)}/metadata.json`);
    return metadataPath;
  } catch (error) {
    console.error('Error saving metadata:', error.message);
    throw new Error(`Failed to save metadata: ${error.message}`);
  }
}

// Helper function to download thumbnail image
async function downloadThumbnail(jobDir, thumbnailUrl) {
  if (!thumbnailUrl) {
    console.log('⚠️ No thumbnail URL provided');
    return null;
  }

  try {
    console.log('🖼️ Downloading thumbnail...');
    const response = await axios.get(thumbnailUrl, { responseType: 'stream' });
    
    // Extract file extension from URL or default to jpg
    const urlParts = thumbnailUrl.split('.');
    const extension = urlParts.length > 1 ? urlParts.pop().split('?')[0] : 'jpg';
    const thumbnailPath = path.join(jobDir, `thumbnail.${extension}`);
    
    const writer = require('fs').createWriteStream(thumbnailPath);
    response.data.pipe(writer);
    
    return new Promise((resolve, reject) => {
      writer.on('finish', () => {
        console.log(`🖼️ Thumbnail saved to: ${path.basename(jobDir)}/thumbnail.${extension}`);
        resolve(thumbnailPath);
      });
      writer.on('error', reject);
    });
  } catch (error) {
    console.error('Error downloading thumbnail:', error.message);
    return null; // Don't fail the whole process if thumbnail download fails
  }
}

// Helper function to save transcript to job folder
async function saveTranscriptToJob(jobDir, transcript) {
  try {
    const transcriptPath = path.join(jobDir, 'transcript.txt');
    await fs.writeFile(transcriptPath, transcript, 'utf-8');
    console.log(`📝 Transcript saved to: ${path.basename(jobDir)}/transcript.txt`);
    return transcriptPath;
  } catch (error) {
    console.error('Error saving transcript:', error.message);
    throw new Error(`Failed to save transcript: ${error.message}`);
  }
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
      max_tokens: 2000,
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

// Helper function to save summary as Markdown file to job folder
async function saveSummaryToJob(jobDir, filename, summary, videoId, metadata) {
  try {
    // Ensure filename ends with .md extension
    const mdFilename = filename.endsWith('.md') ? filename : `${filename}.md`;
    
    // Create full file path in job directory
    const filePath = path.join(jobDir, mdFilename);
    
    // Add metadata to the markdown content
    const timestamp = new Date().toISOString();
    const title = metadata ? metadata.title : `YouTube Video ${videoId}`;
    const url = metadata ? metadata.url : `https://www.youtube.com/watch?v=${videoId}`;
    
    const markdownContent = `# YouTube Video Summary

**Title:** ${title}  
**URL:** ${url}  
**Video ID:** ${videoId}  
**Generated:** ${timestamp}  

---

${summary}

---
*Generated by YouTube Transcript Extractor*
`;
    
    // Write the file
    await fs.writeFile(filePath, markdownContent, 'utf-8');
    
    console.log(`💾 Summary saved to: ${path.basename(jobDir)}/${mdFilename}`);
    return mdFilename;
  } catch (error) {
    console.error('Error saving summary file:', error.message);
    return null;
  }
}

// Legacy function for backward compatibility (still saves to summaries folder)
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