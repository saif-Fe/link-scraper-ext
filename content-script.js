// Helper function to check if a URL is external
function isExternalUrl(url) {
  try {
    const currentHost = window.location.hostname;
    const linkHost = new URL(url).hostname;
    return linkHost !== currentHost && linkHost !== '';
  } catch {
    return false;
  }
}

// Function to scrape and filter links
function scrapeLinks() {
  console.log('[CONTENT] Scraping links from:', window.location.href);
  const links = Array.from(document.getElementsByTagName('a'))
    .map(link => {
      const href = link.href;
      // Skip javascript: links, empty hrefs, and fragments
      if (!href || href.startsWith('javascript:') || href.startsWith('#')) {
        return null;
      }

      const text = link.textContent.trim() || link.getAttribute('aria-label') || link.title || href;
      const isExternal = isExternalUrl(href);

      return {
        href,
        text,
        isExternal
      };
    })
    .filter(Boolean) // Remove null entries
    .filter((link, index, self) =>
      // Remove duplicates based on href
      index === self.findIndex((l) => l.href === link.href)
    );

  console.log('[CONTENT] Total unique links found:', links.length);

  // Send links to background script
  chrome.runtime.sendMessage({
    type: 'LINKS_SCRAPED',
    links
  }).then(() => {
    console.log('[CONTENT] Successfully sent LINKS_SCRAPED to background');
  }).catch(error => {
    console.error('[CONTENT] Error sending links:', error);
  });
}

// Only set up the observer if it doesn't exist
if (!window._linkScraperObserver) {
  // Initial scrape
  scrapeLinks();

  // Set up mutation observer to detect dynamically added links
  window._linkScraperObserver = new MutationObserver((mutations) => {
    // Check if any mutations added new links
    const hasNewLinks = mutations.some(mutation => {
      return Array.from(mutation.addedNodes).some(node => {
        return node.nodeType === 1 && (
          node.tagName === 'A' ||
          node.getElementsByTagName('a').length > 0
        );
      });
    });

    if (hasNewLinks) {
      console.debug('New links detected, re-scraping...');
      scrapeLinks();
    }
  });

  // Start observing
  window._linkScraperObserver.observe(document.body, {
    childList: true,
    subtree: true
  });

  console.debug('Link scraper observer initialized');
}