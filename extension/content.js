// Content script for YouTube pages
// This script runs on YouTube pages and can interact with the DOM if needed

console.log('YouTube Transcript Extractor: Content script loaded');

// Listen for messages from popup or background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getVideoInfo') {
    // Extract video information from the current page
    const videoTitle = document.querySelector('h1.title yt-formatted-string')?.textContent || 
                      document.querySelector('#title h1')?.textContent || 
                      'Unknown Title';
    
    const videoId = new URLSearchParams(window.location.search).get('v');
    
    sendResponse({
      title: videoTitle,
      videoId: videoId,
      url: window.location.href
    });
  }
  
  return true; // Keep the message channel open for async response
});

// Optional: Detect when user navigates to a new video
let currentVideoId = new URLSearchParams(window.location.search).get('v');

// Watch for URL changes (YouTube is a SPA)
const observer = new MutationObserver(() => {
  const newVideoId = new URLSearchParams(window.location.search).get('v');
  if (newVideoId && newVideoId !== currentVideoId) {
    currentVideoId = newVideoId;
    console.log('YouTube Transcript Extractor: New video detected:', newVideoId);
  }
});

// Start observing
observer.observe(document.body, { childList: true, subtree: true });