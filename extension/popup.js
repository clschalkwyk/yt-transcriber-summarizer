document.addEventListener('DOMContentLoaded', function() {
  const extractBtn = document.getElementById('extract-btn');
  const status = document.getElementById('status');

  extractBtn.addEventListener('click', async function() {
    try {
      // Get current tab URL
      const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
      
      if (!tab.url.includes('youtube.com/watch')) {
        updateStatus('Please navigate to a YouTube video', 'error');
        return;
      }

      // Disable button and show loading state
      extractBtn.disabled = true;
      updateStatus('Extracting transcript...', 'loading');

      // Send to backend API
      const response = await fetch('http://localhost:3000/extract-transcript', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ url: tab.url })
      });

      const result = await response.json();
      
      if (result.success) {
        updateStatus('Success! Check console for summary', 'success');
        console.log('=== YOUTUBE TRANSCRIPT EXTRACTOR ===');
        console.log('Video URL:', tab.url);
        console.log('\n=== FULL TRANSCRIPT ===');
        console.log(result.transcript);
        console.log('\n=== AI SUMMARY ===');
        console.log(result.summary);
        
        // Store in Chrome storage for future access
        chrome.storage.local.set({
          lastExtraction: {
            url: tab.url,
            transcript: result.transcript,
            summary: result.summary,
            timestamp: new Date().toISOString()
          }
        });
      } else {
        updateStatus(`Error: ${result.error}`, 'error');
        console.error('Extraction failed:', result.error);
      }
    } catch (error) {
      updateStatus(`Connection error: ${error.message}`, 'error');
      console.error('Network error:', error);
    } finally {
      // Re-enable button
      extractBtn.disabled = false;
    }
  });

  function updateStatus(message, type) {
    status.textContent = message;
    status.className = type;
  }

  // Check if we're on a YouTube video page on popup open
  chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
    const currentTab = tabs[0];
    if (currentTab && currentTab.url.includes('youtube.com/watch')) {
      updateStatus('Ready to extract transcript', 'success');
    } else {
      updateStatus('Navigate to a YouTube video first', 'error');
      extractBtn.disabled = true;
    }
  });
});