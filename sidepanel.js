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

let allLinks = [];
let currentUrl = '';
let currentView = 'list'; // 'list' or 'tree'
let treeViz = null;
let linkTree = null;
let selectedNode = null;

function showError(message, url = '') {
  try {
    const container = document.getElementById('links-list');
    let details = '';

    // Provide more specific error messages based on URL
    if (url.startsWith('view-source:')) {
      details = 'Source view pages cannot be accessed. Please visit the original page instead.';
    } else if (url.startsWith('chrome://')) {
      details = 'Chrome system pages cannot be accessed by extensions for security reasons.';
    } else if (url.startsWith('chrome-extension://')) {
      details = 'Extension pages cannot be accessed by other extensions.';
    } else if (!url.startsWith('http')) {
      details = 'Only regular web pages can be accessed by extensions.';
    } else {
      details = 'This page cannot be accessed by extensions due to browser security restrictions.';
    }

    container.innerHTML = `
      <div class="p-4 bg-red-50 border border-red-200 rounded-lg text-red-800">
        ${message !== details
          ? `<div class="font-medium">${message}</div>
             <div class="mt-2 font-medium">${details}</div>`
          : `<div class="font-medium">${details}</div>`
        }
        ${url.startsWith('view-source:') ? `
          <div class="mt-2">
            <a href="${url.replace('view-source:', '')}"
               class="text-blue-600 hover:text-blue-800 text-sm underline"
               target="_blank">
              Visit original page
            </a>
          </div>
        ` : ''}
      </div>
    `;
    updateDownloadButton();
  } catch (error) {
    console.error('Error showing error message:', error);
  }
}

function showEmptyState() {
  try {
    const container = document.getElementById('links-list');
    container.innerHTML = `
      <div class="p-8 text-center text-slate-500 text-sm bg-slate-100 rounded-lg">
        No links found on this page.
      </div>
    `;
    updateDownloadButton();
  } catch (error) {
    console.error('Error showing empty state:', error);
  }
}

function renderLinks(links) {
  try {
    const container = document.getElementById('links-list');
    if (!container) {
      console.error('Links container not found');
      return;
    }

    if (!Array.isArray(links)) {
      console.error('Invalid links data:', links);
      showError('An error occurred while displaying links');
      return;
    }

    container.innerHTML = '';

    links.forEach(link => {
      const linkElement = document.createElement('div');
      linkElement.className = 'p-3 mb-2 bg-white border border-slate-200 rounded-lg hover:border-blue-500 hover:shadow-sm transition-all cursor-pointer';

      const textElement = document.createElement('div');
      textElement.className = 'text-sm mb-1 break-words';
      textElement.textContent = link.text || 'Untitled Link';

      if (link.isExternal) {
        const badge = document.createElement('span');
        badge.className = 'ml-2 px-2 py-0.5 text-xs bg-slate-100 text-slate-600 rounded';
        badge.textContent = 'external';
        textElement.appendChild(badge);
      }

      const hrefElement = document.createElement('div');
      hrefElement.className = 'text-xs text-blue-500 break-all';
      hrefElement.textContent = link.href;

      linkElement.appendChild(textElement);
      linkElement.appendChild(hrefElement);

      // Click on link - automatically adds to tree if tree exists
      linkElement.addEventListener('click', () => {
        handleLinkClick(link);
      });

      container.appendChild(linkElement);
    });

    updateDownloadButton();
  } catch (error) {
    console.error('Error rendering links:', error);
    showError('An error occurred while displaying links');
  }
}

// Handle link click - navigate to the link
function handleLinkClick(link) {
  if (link.isExternal) {
    // External link - open in new tab
    chrome.tabs.create({ url: link.href, active: true });
  } else {
    // Internal link - navigate in current tab
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.update(tabs[0].id, { url: link.href });
      }
    });
  }
}

function filterLinks() {
  try {
    const searchInput = document.getElementById('search');
    const externalOnlyInput = document.getElementById('external-only');

    if (!searchInput || !externalOnlyInput || !Array.isArray(allLinks)) {
      console.error('Missing required elements or invalid links data');
      return;
    }

    const searchTerm = searchInput.value.toLowerCase();
    const externalOnly = externalOnlyInput.checked;

    let filteredLinks = allLinks;

    if (searchTerm) {
      filteredLinks = filteredLinks.filter(link =>
        link.text.toLowerCase().includes(searchTerm) ||
        link.href.toLowerCase().includes(searchTerm)
      );
    }

    if (externalOnly) {
      filteredLinks = filteredLinks.filter(link => link.isExternal);
    }

    renderLinks(filteredLinks);
  } catch (error) {
    console.error('Error filtering links:', error);
    showError('An error occurred while filtering links');
  }
}

function updateDownloadButton() {
  try {
    const downloadBtn = document.getElementById('download-btn');
    const downloadFormat = document.getElementById('download-format');
    downloadBtn.disabled = !allLinks || allLinks.length === 0;
  } catch (error) {
    console.error('Error updating download button:', error);
  }
}

function downloadLinks() {
  try {
    if (!allLinks || allLinks.length === 0) return;

    const searchTerm = document.getElementById('search').value.toLowerCase();
    const externalOnly = document.getElementById('external-only').checked;
    const downloadFormat = document.getElementById('download-format').value;

    let linksToExport = allLinks;

    if (searchTerm) {
      linksToExport = linksToExport.filter(link =>
        link.text.toLowerCase().includes(searchTerm) ||
        link.href.toLowerCase().includes(searchTerm)
      );
    }

    if (externalOnly) {
      linksToExport = linksToExport.filter(link => link.isExternal);
    }

    let content = '';
    let filename = '';
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

    if (downloadFormat === 'csv') {
      content = [
        ['Text', 'URL', 'Is External'].join(','),
        ...linksToExport.map(link => [
          `"${link.text.replace(/"/g, '""')}"`,
          `"${link.href}"`,
          link.isExternal
        ].join(','))
      ].join('\n');
      filename = `links-${timestamp}.csv`;
    } else {
      content = linksToExport.map(link =>
        `${link.text}\n${link.href}\n${link.isExternal ? '[external]' : '[internal]'}\n`
      ).join('\n');
      filename = `links-${timestamp}.txt`;
    }

    const blob = new Blob([content], {
      type: downloadFormat === 'csv' ? 'text/csv;charset=utf-8;' : 'text/plain;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.display = 'none';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error('Error downloading links:', error);
  }
}

// ==================== Tree View Functions ====================

function initTreeVisualization() {
  treeViz = new TreeVisualization('tree-visualization');
  if (treeViz.init()) {
    treeViz.setOnNodeClick(handleTreeNodeClick);
  }
}

function switchView(view) {
  currentView = view;
  
  const tabList = document.getElementById('tab-list');
  const tabTree = document.getElementById('tab-tree');
  const listHeader = document.getElementById('list-header');
  const treeHeader = document.getElementById('tree-header');
  const linksList = document.getElementById('links-list');
  const treeContainer = document.getElementById('tree-container');
  const nodeDetails = document.getElementById('node-details');
  
  if (view === 'list') {
    tabList.classList.add('active', 'border-blue-500', 'text-blue-600');
    tabList.classList.remove('border-transparent', 'text-slate-500');
    tabTree.classList.remove('active', 'border-blue-500', 'text-blue-600');
    tabTree.classList.add('border-transparent', 'text-slate-500');
    
    listHeader.classList.remove('hidden');
    treeHeader.classList.add('hidden');
    linksList.classList.remove('hidden');
    treeContainer.classList.add('hidden');
    nodeDetails.classList.add('hidden');
  } else {
    tabTree.classList.add('active', 'border-blue-500', 'text-blue-600');
    tabTree.classList.remove('border-transparent', 'text-slate-500');
    tabList.classList.remove('active', 'border-blue-500', 'text-blue-600');
    tabList.classList.add('border-transparent', 'text-slate-500');
    
    treeHeader.classList.remove('hidden');
    listHeader.classList.add('hidden');
    treeContainer.classList.remove('hidden');
    linksList.classList.add('hidden');
    
    renderTree();
  }
}

function renderTree() {
  if (!treeViz) {
    initTreeVisualization();
  }
  
  const clearBtn = document.getElementById('clear-tree-btn');
  const hasTree = linkTree && Array.isArray(linkTree) && linkTree.length > 0;
  clearBtn.disabled = !hasTree;
  
  if (hasTree) {
    treeViz.render(linkTree);
  } else {
    treeViz.showEmpty();
  }
}

function handleTreeNodeClick(nodeData) {
  selectedNode = nodeData;
  showNodeDetails(nodeData);
}

function showNodeDetails(node) {
  const detailsPanel = document.getElementById('node-details');
  const nodeTitle = document.getElementById('node-title');
  const nodeUrl = document.getElementById('node-url');
  const nodeStats = document.getElementById('node-stats');
  const exploreBtn = document.getElementById('explore-node-btn');
  
  nodeTitle.textContent = node.name || 'Unnamed Node';
  nodeUrl.textContent = node.url;
  
  const childCount = (node.children || []).length;
  nodeStats.textContent = `${childCount} child links ${node.explored ? '(explored)' : '(not explored)'}`;
  
  // Update explore button state
  exploreBtn.textContent = node.explored ? 'Re-explore' : 'Explore Links';
  
  detailsPanel.classList.remove('hidden');
}

function hideNodeDetails() {
  document.getElementById('node-details').classList.add('hidden');
  selectedNode = null;
}

function startTreeFromCurrentPage() {
  if (!currentUrl || allLinks.length === 0) {
    alert('Please navigate to a page with links first.');
    return;
  }
  
  // Get page title from the document or URL
  let pageTitle = currentUrl;
  try {
    const urlObj = new URL(currentUrl);
    pageTitle = urlObj.hostname + urlObj.pathname;
  } catch {}
  
  chrome.runtime.sendMessage({
    type: 'START_TREE',
    url: currentUrl,
    text: pageTitle,
    links: allLinks
  });
}

function clearTree() {
  if (confirm('Are you sure you want to clear the link tree? This cannot be undone.')) {
    chrome.runtime.sendMessage({ type: 'CLEAR_TREE' }, () => {
      linkTree = null;
      hideNodeDetails();
      renderTree();
    });
  }
}

function exploreSelectedNode() {
  if (!selectedNode) return;
  
  // Notify background that we're exploring this node
  chrome.runtime.sendMessage({
    type: 'EXPLORE_NODE',
    nodeId: selectedNode.id,
    url: selectedNode.url
  });
  
  // Navigate to the page - internal in same tab, external in new tab
  if (selectedNode.isExternal) {
    chrome.tabs.create({ url: selectedNode.url, active: true });
  } else {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.update(tabs[0].id, { url: selectedNode.url });
      }
    });
  }
}

function openSelectedNode() {
  if (!selectedNode) return;
  
  // Notify background that we're exploring this node
  chrome.runtime.sendMessage({
    type: 'EXPLORE_NODE',
    nodeId: selectedNode.id,
    url: selectedNode.url
  });
  
  // Same behavior - internal in same tab, external in new tab
  if (selectedNode.isExternal) {
    chrome.tabs.create({ url: selectedNode.url, active: true });
  } else {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.update(tabs[0].id, { url: selectedNode.url });
      }
    });
  }
}

// ==================== Event Listeners ====================

// Message handling - set up immediately
chrome.runtime.onMessage.addListener((message, sender) => {
  console.log('[SIDEPANEL] Received message:', message.type, message);

  if (message.type === 'UPDATE_SIDEPANEL') {
    console.log('[SIDEPANEL] Updating with', message.links.length, 'links for:', message.url);
    currentUrl = message.url;
    allLinks = message.links;
    filterLinks();
    
    // Only send UPDATE_NODE_LINKS if tree exists
    if (linkTree && Array.isArray(linkTree) && linkTree.length > 0) {
      console.debug('Sending UPDATE_NODE_LINKS for:', message.url);
      chrome.runtime.sendMessage({
        type: 'UPDATE_NODE_LINKS',
        url: message.url,
        links: message.links
      });
    }
  } else if (message.type === 'UPDATE_TREE') {
    console.debug('Updating tree:', message.tree);
    linkTree = message.tree;
    if (currentView === 'tree') {
      renderTree();
    }
  } else if (message.type === 'ERROR') {
    console.error('Error:', message.error);
    showError(message.error, message.url);
  }
});

// Helper function for URL labels
function getUrlLabel(url) {
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname === '/' ? '' : urlObj.pathname;
    return urlObj.hostname + pathname;
  } catch {
    return url;
  }
}

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  console.debug('DOM loaded, initializing sidepanel');
  
  // Set up event listeners
  document.getElementById('tab-list').addEventListener('click', () => switchView('list'));
  document.getElementById('tab-tree').addEventListener('click', () => switchView('tree'));
  
  document.getElementById('start-tree-btn').addEventListener('click', startTreeFromCurrentPage);
  document.getElementById('clear-tree-btn').addEventListener('click', clearTree);
  document.getElementById('close-details').addEventListener('click', hideNodeDetails);
  document.getElementById('explore-node-btn').addEventListener('click', exploreSelectedNode);
  document.getElementById('open-node-btn').addEventListener('click', openSelectedNode);
  
  document.getElementById('search').addEventListener('input', filterLinks);
  document.getElementById('external-only').addEventListener('change', filterLinks);
  document.getElementById('download-btn').addEventListener('click', downloadLinks);
  document.getElementById('download-format').addEventListener('change', updateDownloadButton);
  
  // Initialize tree visualization
  initTreeVisualization();
  
  // Request current tree state on load
  chrome.runtime.sendMessage({ type: 'GET_TREE' }, (response) => {
    if (response && response.tree) {
      console.debug('Loaded existing tree:', response.tree);
      linkTree = response.tree;
    }
  });
  
  // Notify background script that sidepanel is ready and request current links
  console.debug('Sidepanel connected, requesting current page links');
  chrome.runtime.sendMessage({ type: 'SIDEPANEL_CONNECTED' });
  chrome.runtime.sendMessage({ type: 'REQUEST_CURRENT_LINKS' });
});