// Constants for error handling and filtering
const RESTRICTED_PROTOCOLS = [
  'chrome:',
  'chrome-extension:',
  'about:',
  'data:',
  'file:',
  'view-source:'
];

const RESTRICTED_HOSTS = [
  'chrome.google.com',
  'chromewebstore.google.com'
];

// Handle side panel behavior
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// State management
const state = {
  activeTabId: null,
  activeWindowId: null,
  lastError: null,
  injectedTabs: new Set(),
  linkTree: null, // Tree data structure for link exploration
  exploringNodeUrl: null // Track which node is being explored
};

// Tree data structure helpers
async function loadLinkTree() {
  try {
    if (!chrome.storage || !chrome.storage.local) {
      console.warn('chrome.storage not available');
      return state.linkTree;
    }
    const result = await chrome.storage.local.get('linkTree');
    state.linkTree = result.linkTree || null;
    return state.linkTree;
  } catch (error) {
    console.error('Error loading link tree:', error);
    return state.linkTree || null;
  }
}

async function saveLinkTree(tree) {
  try {
    state.linkTree = tree;
    if (!chrome.storage || !chrome.storage.local) {
      console.warn('chrome.storage not available, tree saved in memory only');
      return true;
    }
    await chrome.storage.local.set({ linkTree: tree });
    return true;
  } catch (error) {
    console.error('Error saving link tree:', error);
    return false;
  }
}

async function clearLinkTree() {
  try {
    state.linkTree = null;
    if (!chrome.storage || !chrome.storage.local) {
      console.warn('chrome.storage not available, tree cleared from memory only');
      return true;
    }
    await chrome.storage.local.remove('linkTree');
    return true;
  } catch (error) {
    console.error('Error clearing link tree:', error);
    return false;
  }
}

// Create a tree node
function createTreeNode(url, text, isExternal = false, explored = false) {
  return {
    id: generateNodeId(),
    url,
    text: text || getUrlLabel(url),
    isExternal,
    children: [],
    explored,
    timestamp: Date.now()
  };
}

function generateNodeId() {
  return `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Get a readable label from URL
function getUrlLabel(url) {
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname === '/' ? '' : urlObj.pathname;
    return urlObj.hostname + pathname;
  } catch {
    return url;
  }
}

// Get domain from URL
function getDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

// Normalize URL for comparison (remove trailing slash, fragment)
function normalizeUrl(url) {
  try {
    const urlObj = new URL(url);
    // Remove fragment and trailing slash
    let normalized = urlObj.origin + urlObj.pathname.replace(/\/$/, '') + urlObj.search;
    return normalized || url;
  } catch {
    return url;
  }
}

// Check if URL already exists anywhere in tree
function urlExistsInTree(tree, url) {
  return findNodeByUrl(tree, url) !== null;
}

// Find a node in the tree by URL (searches all roots)
function findNodeByUrl(tree, url) {
  if (!tree) return null;
  
  const normalizedUrl = normalizeUrl(url);
  console.debug('Finding node for URL:', url, '-> normalized:', normalizedUrl);
  
  // Tree is an array of root nodes
  for (const root of tree) {
    const found = findNodeByUrlRecursive(root, normalizedUrl);
    if (found) {
      console.debug('Found node:', found.url);
      return found;
    }
  }
  console.debug('Node not found for URL:', normalizedUrl);
  return null;
}

function findNodeByUrlRecursive(node, normalizedUrl) {
  if (!node) return null;
  
  const nodeNormalizedUrl = normalizeUrl(node.url);
  if (nodeNormalizedUrl === normalizedUrl) return node;
  
  for (const child of node.children || []) {
    const found = findNodeByUrlRecursive(child, normalizedUrl);
    if (found) return found;
  }
  return null;
}

// Find a node in the tree by ID
function findNodeById(tree, id) {
  if (!tree) return null;
  
  for (const root of tree) {
    const found = findNodeByIdRecursive(root, id);
    if (found) return found;
  }
  return null;
}

function findNodeByIdRecursive(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const found = findNodeByIdRecursive(child, id);
    if (found) return found;
  }
  return null;
}

// Find or create a domain root node
function findOrCreateDomainRoot(tree, domain, isExternal) {
  // Look for existing domain root
  for (const root of tree) {
    if (getDomain(root.url) === domain) {
      return root;
    }
  }
  
  // Create new domain root
  const domainUrl = `https://${domain}`;
  const newRoot = createTreeNode(domainUrl, domain, isExternal, false);
  tree.push(newRoot);
  return newRoot;
}

// Find the best parent node for a URL based on path hierarchy
// Returns the node with the longest matching path prefix
function findBestParentForUrl(tree, url, domain) {
  const urlObj = new URL(url);
  const urlPath = urlObj.pathname;
  
  let bestMatch = null;
  let longestMatchLength = 0;
  
  // Search through all nodes in the domain
  function searchNodes(node) {
    if (!node) return;
    
    // Only consider nodes from the same domain
    if (getDomain(node.url) === domain) {
      const nodeUrlObj = new URL(node.url);
      const nodePath = nodeUrlObj.pathname;
      
      // Check if this node's path is a prefix of the target URL's path
      if (urlPath.startsWith(nodePath) && nodePath !== urlPath) {
        // This is a potential parent - check if it's the longest match
        if (nodePath.length > longestMatchLength) {
          longestMatchLength = nodePath.length;
          bestMatch = node;
        }
      }
    }
    
    // Recursively search children
    if (node.children) {
      for (const child of node.children) {
        searchNodes(child);
      }
    }
  }
  
  // Search all roots
  for (const root of tree) {
    searchNodes(root);
  }
  
  return bestMatch;
}

// Add a child node to a parent node (avoids duplicates)
function addChildToNode(parentNode, childNode) {
  if (!parentNode.children) {
    parentNode.children = [];
  }
  // Check if child already exists by URL (normalized)
  const normalizedChildUrl = normalizeUrl(childNode.url);
  const existing = parentNode.children.find(c => normalizeUrl(c.url) === normalizedChildUrl);
  if (!existing) {
    parentNode.children.push(childNode);
    return true;
  }
  return false;
}

// Count all nodes in tree (for debugging)
function countAllNodes(tree) {
  let count = 0;
  for (const root of tree) {
    count += countNodesRecursive(root);
  }
  return count;
}

function countNodesRecursive(node) {
  if (!node) return 0;
  let count = 1;
  for (const child of node.children || []) {
    count += countNodesRecursive(child);
  }
  return count;
}

// Build tree structure from links, grouped by domain
function buildTreeFromLinks(currentUrl, links, currentDomain) {
  const tree = [];
  
  // Create the current page node as the main root
  const currentPageNode = createTreeNode(currentUrl, getUrlLabel(currentUrl), false, true);
  
  // Find the domain root for current page or create it
  const mainRoot = createTreeNode(`https://${currentDomain}`, currentDomain, false, true);
  
  // If current URL is the domain root, use it directly
  if (currentUrl === `https://${currentDomain}` || currentUrl === `https://${currentDomain}/`) {
    mainRoot.url = currentUrl;
    mainRoot.explored = true;
    tree.push(mainRoot);
    
    // Add all links as children grouped appropriately
    addLinksToTree(tree, mainRoot, links, currentDomain);
  } else {
    // Current page is a subpage - add it under domain root
    tree.push(mainRoot);
    mainRoot.children.push(currentPageNode);
    
    // Add all links as children of the current page
    addLinksToTree(tree, currentPageNode, links, currentDomain);
  }
  
  return tree;
}

// Add links to tree with intelligent hierarchical placement
function addLinksToTree(tree, exploredNode, links, currentDomain) {
  console.log('[BACKGROUND] addLinksToTree: processing', links.length, 'links from', exploredNode.url);
  let addedCount = 0;
  let skippedCount = 0;
  
  // Get the domain of the page being explored
  const exploredDomain = getDomain(exploredNode.url);
  
  for (const link of links) {
    const linkDomain = getDomain(link.href);
    if (!linkDomain) continue;
    
    // Skip if this URL already exists in the tree
    if (urlExistsInTree(tree, link.href)) {
      skippedCount++;
      console.debug('Skipping duplicate URL:', link.href);
      continue;
    }
    
    // A link is "internal" if it's from the same domain as the currently explored page
    // This means when exploring an external site, its own links are treated as internal to that site
    const isInternal = linkDomain === exploredDomain;
    
    // Find the best parent based on path hierarchy
    const bestParent = findBestParentForUrl(tree, link.href, linkDomain);
    
    if (bestParent) {
      // Found a parent with a longer matching path - add as its child
      const childNode = createTreeNode(link.href, link.text, false, false);
      if (addChildToNode(bestParent, childNode)) {
        addedCount++;
        console.debug(`Added ${isInternal ? 'internal' : 'cross-domain'} link under best parent:`, link.href, 'parent:', bestParent.url);
      }
    } else {
      // No better parent found - add to domain root
      // For domain roots: only mark as external if it's not the explored domain
      const isDomainExternal = linkDomain !== exploredDomain;
      const domainRoot = findOrCreateDomainRoot(tree, linkDomain, isDomainExternal);
      
      // If we're exploring this domain, update its external status
      if (linkDomain === exploredDomain && domainRoot.isExternal) {
        domainRoot.isExternal = false;
        console.debug('Updated domain root to internal:', linkDomain);
      }
      
      // Check if this is the domain root URL itself
      const normalizedLink = normalizeUrl(link.href);
      const normalizedDomainRoot = normalizeUrl(domainRoot.url);
      
      if (normalizedLink === normalizedDomainRoot) {
        console.debug('Skipping domain root duplicate:', link.href);
        skippedCount++;
      } else {
        // All links under a domain are marked as non-external relative to that domain
        const childNode = createTreeNode(link.href, link.text, false, false);
        if (addChildToNode(domainRoot, childNode)) {
          addedCount++;
          console.debug(`Added ${isInternal ? 'internal' : 'cross-domain'} link under domain root:`, link.href, 'domain:', linkDomain);
        }
      }
    }
  }
  
  console.log('[BACKGROUND] addLinksToTree complete: added', addedCount, 'nodes, skipped', skippedCount, 'duplicates');
}

// Helper function to safely send messages
async function sendMessageToSidePanel(message) {
  try {
    if (!chrome.runtime || !chrome.runtime.sendMessage) {
      console.warn('chrome.runtime not available');
      return;
    }
    await chrome.runtime.sendMessage(message);
  } catch (error) {
    // Ignore errors when sidepanel is not open or context is invalid
    if (!error.message.includes('receiving end does not exist') && 
        !error.message.includes('Extension context invalidated')) {
      console.error('Error sending message to sidepanel:', error);
    }
  }
}

// Helper function to check if URL is injectable
function canInjectScript(url) {
  try {
    // Handle view-source: protocol
    if (url.startsWith('view-source:')) {
      return false;
    }

    const urlObj = new URL(url);

    // Check for restricted protocols
    if (RESTRICTED_PROTOCOLS.some(protocol => urlObj.protocol.startsWith(protocol))) {
      return false;
    }

    // Check for restricted hosts
    if (RESTRICTED_HOSTS.includes(urlObj.hostname)) {
      return false;
    }

    // Check for invalid URLs
    if (!urlObj.protocol.startsWith('http')) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

// Helper function to get friendly error message
function getFriendlyErrorMessage(url) {
  try {
    if (!url) {
      return 'No URL available. Please navigate to a valid web page.';
    }
    
    // Handle view-source: protocol
    if (url.startsWith('view-source:')) {
      return 'Source view pages cannot be accessed by extensions. Please visit the original page instead.';
    }

    const urlObj = new URL(url);

    if (urlObj.protocol.startsWith('chrome:')) {
      return 'Chrome system pages cannot be accessed by extensions for security reasons.';
    }

    if (urlObj.protocol.startsWith('chrome-extension:')) {
      return 'Extension pages cannot be accessed by other extensions.';
    }

    if (RESTRICTED_HOSTS.includes(urlObj.hostname)) {
      return 'This page is restricted and cannot be accessed by extensions.';
    }

    if (!urlObj.protocol.startsWith('http')) {
      return `Pages using ${urlObj.protocol} protocol cannot be accessed by extensions.`;
    }

    return 'This page cannot be accessed by extensions.';
  } catch {
    return 'Invalid or malformed URL. Please check the page address.';
  }
}

// Helper function to inject content script and scrape links
async function scrapeLinks(tabId) {
  try {
    if (!tabId) {
      console.error('Invalid tab ID');
      return;
    }

    const tab = await chrome.tabs.get(tabId).catch(error => {
      console.error('Error getting tab:', error);
      return null;
    });

    if (!tab) {
      console.error('Tab not found:', tabId);
      return;
    }

    if (!tab.url || !canInjectScript(tab.url)) {
      console.debug(`Cannot inject script into ${tab.url || 'this type of page'}`);
      const errorMessage = getFriendlyErrorMessage(tab.url);
      await sendMessageToSidePanel({
        type: 'ERROR',
        error: errorMessage,
        url: tab.url
      });
      return;
    }

    // Always inject content script (Chrome handles duplicates)
    console.debug('Injecting content script into tab:', tabId, tab.url);
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content-script.js']
    });
    state.injectedTabs.add(tabId);

  } catch (error) {
    console.error('Error in scrapeLinks:', error);
    const errorMessage = error.message.includes('Cannot access contents of url')
      ? 'This page cannot be accessed by extensions due to security restrictions.'
      : 'An error occurred while processing the page.';

    await sendMessageToSidePanel({
      type: 'ERROR',
      error: errorMessage,
      url: tab?.url
    });
  }
}

// Handle tab activation
async function onTabActivated({ tabId, windowId }) {
  console.debug('Tab activated:', tabId);
  state.activeTabId = tabId;
  state.activeWindowId = windowId;
  await scrapeLinks(tabId);
}

// Handle tab updates
async function onTabUpdated(tabId, changeInfo, tab) {
  // Remove from injected tabs on URL change (do this first)
  if (changeInfo.url) {
    console.debug('Tab URL changed:', tabId, changeInfo.url);
    state.injectedTabs.delete(tabId);
  }
  
  // Scrape when page completes loading
  if (changeInfo.status === 'complete') {
    console.debug('Tab load complete:', tabId, 'active:', tab.active);
    
    // Update active tab if this is the active tab
    if (tab.active) {
      state.activeTabId = tabId;
      state.activeWindowId = tab.windowId;
    }
    
    // Scrape links for active tab
    if (tab.active) {
      await scrapeLinks(tabId);
    }
  }
}

// Handle tab attachment
async function onTabAttached(tabId, { newWindowId }) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.active) {
      console.debug('Tab attached:', tabId);
      state.activeTabId = tabId;
      state.activeWindowId = newWindowId;
      await scrapeLinks(tabId);
    }
  } catch (error) {
    console.error('Error handling tab attachment:', error);
  }
}

// Handle new tab creation
async function onTabCreated(tab) {
  if (tab.active) {
    console.debug('New tab created:', tab.id);
    state.activeTabId = tab.id;
    state.activeWindowId = tab.windowId;
    if (tab.url) {
      await scrapeLinks(tab.id);
    }
  }
}

// Handle tab removal
async function onTabRemoved(tabId, removeInfo) {
  try {
    // Clean up state for removed tab
    if (tabId === state.activeTabId) {
      console.debug('Active tab removed:', tabId);
      state.activeTabId = null;

      // Get the active tab in the window where the tab was closed
      const [newActiveTab] = await chrome.tabs.query({
        active: true,
        windowId: removeInfo.windowId
      });

      if (newActiveTab) {
        console.debug('Switching to new active tab:', newActiveTab.id);
        state.activeTabId = newActiveTab.id;
        await scrapeLinks(newActiveTab.id);
      }
    }

    // Clean up injected state
    state.injectedTabs.delete(tabId);

  } catch (error) {
    console.error('Error handling tab removal:', error);
  }
}

// Handle window removal
function onWindowRemoved(windowId) {
  if (windowId === state.activeWindowId) {
    console.debug('Window removed:', windowId);
    state.activeWindowId = null;
    state.activeTabId = null;
  }
}

// Listen for messages from content script and sidepanel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  try {
    // Check if extension context is valid
    if (!chrome.runtime || !chrome.runtime.id) {
      console.warn('Extension context invalidated, ignoring message');
      return false;
    }
    
    if (!message || !message.type) {
      console.error('Invalid message received:', message);
      return false;
    }

    if (message.type === 'SIDEPANEL_CONNECTED' && state.activeTabId) {
      // When sidepanel connects, scrape the current tab and send tree
      scrapeLinks(state.activeTabId);
      loadLinkTree().then(tree => {
        if (tree) {
          sendMessageToSidePanel({
            type: 'UPDATE_TREE',
            tree
          });
        }
      });
      return false;
    }

    if (message.type === 'REQUEST_CURRENT_LINKS' && state.activeTabId) {
      // Explicitly request to scrape current page
      console.debug('REQUEST_CURRENT_LINKS received, scraping active tab:', state.activeTabId);
      scrapeLinks(state.activeTabId);
      return false;
    }

    // Handle tree-related messages from sidepanel
    if (message.type === 'START_TREE') {
      // Start a new tree with the given URL as root, adding all links
      const currentDomain = getDomain(message.url);
      const newTree = buildTreeFromLinks(message.url, message.links || [], currentDomain);
      
      saveLinkTree(newTree).then(() => {
        sendMessageToSidePanel({
          type: 'UPDATE_TREE',
          tree: newTree
        });
      });
      return false;
    }

    if (message.type === 'GET_TREE') {
      loadLinkTree().then(tree => {
        sendResponse({ tree });
      });
      return true; // Will respond asynchronously
    }

    if (message.type === 'CLEAR_TREE') {
      clearLinkTree().then(() => {
        sendMessageToSidePanel({
          type: 'UPDATE_TREE',
          tree: null
        });
        sendResponse({ success: true });
      });
      return true;
    }

    if (message.type === 'EXPLORE_NODE') {
      // Mark a node as being explored (called before navigation)
      console.debug('EXPLORE_NODE received:', message.url);
      
      loadLinkTree().then(tree => {
        if (!tree || !Array.isArray(tree)) {
          console.debug('No tree exists');
          return;
        }
        
        const node = findNodeByUrl(tree, message.url);
        if (node) {
          console.debug('Marking node as being explored:', node.url);
          // Store the node ID that's being explored for later matching
          state.exploringNodeUrl = message.url;
        } else {
          console.debug('Node not found for URL:', message.url);
        }
      });
      return false;
    }

    if (message.type === 'UPDATE_NODE_LINKS') {
      // Update a node's links when a page is explored/visited
      console.log('[BACKGROUND] UPDATE_NODE_LINKS received for URL:', message.url, 'with', message.links?.length, 'links');
      
      loadLinkTree().then(tree => {
        if (!tree || !Array.isArray(tree)) {
          console.debug('No tree exists or tree is not an array');
          return;
        }
        
        console.debug('Current tree has', tree.length, 'root nodes');
        
        const node = findNodeByUrl(tree, message.url);
        if (node) {
          console.log('[BACKGROUND] Found node in tree:', node.url, 'domain:', getDomain(node.url));
          
          // Mark as explored and add all new links as children
          node.explored = true;
          const nodeDomain = getDomain(node.url);
          const linksBefore = countAllNodes(tree);
          
          // Add links to the tree using the node's domain as context
          addLinksToTree(tree, node, message.links || [], nodeDomain);
          
          const linksAfter = countAllNodes(tree);
          console.log('[BACKGROUND] Tree updated: nodes before:', linksBefore, 'after:', linksAfter, 'added:', (linksAfter - linksBefore));
          
          saveLinkTree(tree).then(() => {
            sendMessageToSidePanel({
              type: 'UPDATE_TREE',
              tree
            });
          });
        } else {
          console.warn('[BACKGROUND] Node NOT found in tree for URL:', message.url);
        }
      });
      return false;
    }

    if (!sender.tab) return false;

    switch (message.type) {
      case 'LINKS_SCRAPED':
        console.log('[BACKGROUND] Links scraped:', message.links.length, 'from', sender.tab.url);
        // Forward links to side panel
        sendMessageToSidePanel({
          type: 'UPDATE_SIDEPANEL',
          links: message.links,
          url: sender.tab.url
        });
        break;

      case 'SCRAPE_ERROR':
        console.error('Scrape error:', message.error);
        sendMessageToSidePanel({
          type: 'ERROR',
          error: message.error,
          url: sender.tab.url
        });
        break;
    }

    return false; // No async response needed
  } catch (error) {
    console.error('Error handling message:', error);
    return false;
  }
});

// Register event listeners
chrome.tabs.onActivated.addListener(onTabActivated);
chrome.tabs.onAttached.addListener(onTabAttached);
chrome.tabs.onCreated.addListener(onTabCreated);
chrome.tabs.onRemoved.addListener(onTabRemoved);
chrome.tabs.onUpdated.addListener(onTabUpdated);
chrome.windows.onRemoved.addListener(onWindowRemoved);