// CC Remote Ctrl - Session Opener
// Used by Windows toast notification click action
// Opens the session page in default browser

const targetUrl = process.argv[2] || 'https://localhost:3344/mobile-list.html';
const { exec } = require('child_process');

console.log('Opening:', targetUrl);

// Use start command to open URL in default browser
exec('start "" "' + targetUrl + '"', (error) => {
    if (error) {
        console.error('Failed to open URL:', error.message);
    }
    process.exit(0);
});
