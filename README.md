# YouTube Transcript Extractor

A simple browser extension and backend API to extract and summarize YouTube video transcripts using AI.

## 🎯 Overview

This project consists of:
- **Browser Extension**: Adds a button to extract transcripts from YouTube videos
- **Backend API**: Extracts transcript text and generates AI summaries using OpenRouter

## 📁 Project Structure

```
├── extension/                 # Browser extension files
│   ├── manifest.json         # Extension configuration
│   ├── popup.html           # Extension UI
│   ├── popup.js            # Extension logic
│   └── content.js          # YouTube page interaction
├── backend/                  # Backend API
│   ├── server.js           # Main API server
│   ├── package.json        # Dependencies
│   └── .env.example        # Environment template
└── README.md               # This file
```

## 🚀 Quick Start

### 1. Backend Setup

```bash
cd backend
npm install
cp .env.example .env
```

Edit `.env` and add your OpenRouter API key:
```
OPENROUTER_API_KEY=your_actual_api_key_here
```

Start the server:
```bash
npm start
```

The API will be running at `http://localhost:3000`

### 2. Browser Extension Installation

1. Open Chrome/Edge browser
2. Go to `chrome://extensions/` (or `edge://extensions/`)
3. Enable "Developer mode" (toggle in top-right)
4. Click "Load unpacked"
5. Select the `extension` folder from this project
6. The extension icon will appear in your toolbar

## 📖 Usage

1. **Start the backend server** (see setup above)
2. **Navigate to a YouTube video** with available transcripts
3. **Click the extension icon** in your browser toolbar
4. **Click "Extract & Summarize"**
5. **Check the browser console** for full transcript and AI summary

### Extension States

- ✅ **Green**: Ready to extract (on YouTube video page)
- ⚠️ **Yellow**: Loading/Processing
- ❌ **Red**: Error or not on YouTube video page

## 🔧 API Endpoints

### GET /
Health check endpoint
```json
{
  "message": "YouTube Transcript Extractor API",
  "status": "running"
}
```

### POST /extract-transcript
Extract transcript from YouTube video
```json
{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID"
}
```

Response:
```json
{
  "success": true,
  "videoId": "VIDEO_ID",
  "transcript": "Full transcript text...",
  "summary": "AI-generated summary...",
  "metadata": {
    "transcriptLength": 1234,
    "wordCount": 200
  }
}
```

## 🛠 Development

### Backend Development

```bash
cd backend
npm install
npm run dev  # Starts with nodemon for auto-restart
```

### Extension Development

1. Make changes to extension files
2. Go to `chrome://extensions/`
3. Click the refresh icon on your extension
4. Test the changes

## ⚠️ Requirements

- **Node.js** 14+ 
- **OpenRouter API Key** (for summaries)
- **Chrome/Edge browser** (Manifest V3 support)
- **YouTube videos with available transcripts**

## 🔑 Getting OpenRouter API Key

1. Go to [OpenRouter](https://openrouter.ai/keys)
2. Sign up/Login
3. Create a new API key
4. Add it to your `.env` file

## 🐛 Troubleshooting

### "Connection error" in extension
- Make sure backend server is running on port 3000
- Check browser console for detailed errors

### "No transcript available"
- Not all YouTube videos have transcripts
- Try a different video with auto-generated or manual captions

### "OpenRouter API error"
- Check your API key is valid
- Ensure you have OpenRouter credits available
- Check the server console for detailed error messages

### Extension not working
- Refresh the extension after making changes
- Check that you're on a `youtube.com/watch` page
- Look at browser console (F12) for error messages

## 📝 Notes

- The extension works only on YouTube video pages (`youtube.com/watch`)
- Transcripts are extracted using the `youtube-transcript` library
- AI summaries are generated using OpenRouter's access to GPT-3.5-turbo model
- Results are logged to browser console and stored locally in Chrome storage

## 🔄 Future Enhancements

- Export transcripts/summaries as text files
- Support for multiple AI providers
- Batch processing of multiple videos
- Custom summarization prompts
- Better UI for displaying results

## 📄 License

MIT License - feel free to use and modify as needed.