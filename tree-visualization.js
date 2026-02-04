// Tree Visualization Module using D3.js
// Renders a cluster dendrogram for link exploration

class TreeVisualization {
  constructor(containerId) {
    this.containerId = containerId;
    this.container = null;
    this.svg = null;
    this.g = null;
    this.tree = null;
    this.margin = { top: 20, right: 150, bottom: 20, left: 80 };
    this.nodeRadius = 6;
    this.onNodeClick = null;
    this.selectedNodeId = null;
  }

  init() {
    this.container = document.getElementById(this.containerId);
    if (!this.container) {
      console.error('Tree container not found:', this.containerId);
      return false;
    }
    // Check if D3 is loaded
    if (typeof d3 === 'undefined') {
      console.error('D3.js is not loaded');
      return false;
    }
    console.debug('TreeVisualization initialized');
    return true;
  }

  clear() {
    if (this.container) {
      this.container.innerHTML = '';
    }
    this.svg = null;
    this.g = null;
  }

  showEmpty() {
    this.clear();
    this.container.innerHTML = `
      <div class="p-8 text-center text-slate-500 text-sm bg-slate-100 rounded-lg">
        <div class="mb-2">No link tree started yet.</div>
        <div class="text-xs">Click "Start Tree" on a page to begin exploring links hierarchically.</div>
      </div>
    `;
  }

  render(treeData) {
    if (!treeData || (Array.isArray(treeData) && treeData.length === 0)) {
      this.showEmpty();
      return;
    }

    if (!this.container) {
      console.error('Container not initialized');
      this.init();
    }

    this.clear();

    console.debug('Rendering tree:', treeData);

    const containerRect = this.container.getBoundingClientRect();
    const width = Math.max(containerRect.width || 400, 350);
    
    // Tree data is now an array of roots - create a virtual root to connect them
    const roots = Array.isArray(treeData) ? treeData : [treeData];
    
    // Create virtual root that contains all domain roots
    const virtualRoot = {
      id: 'virtual-root',
      name: 'Link Tree',
      url: '',
      explored: true,
      isExternal: false,
      isVirtualRoot: true,
      children: roots.map(root => this.convertToHierarchy(root))
    };
    
    console.debug('Virtual root:', virtualRoot);
    
    const root = d3.hierarchy(virtualRoot);
    
    // Calculate dynamic height based on number of nodes
    const nodeCount = root.descendants().length;
    const minHeight = 400;
    const heightPerNode = 35;
    const height = Math.max(minHeight, nodeCount * heightPerNode);
    
    console.debug('Tree dimensions:', { width, height, nodeCount });

    // Create tree layout (not cluster, for better spacing)
    const treeLayout = d3.tree()
      .size([height - this.margin.top - this.margin.bottom, width - this.margin.left - this.margin.right])
      .separation((a, b) => (a.parent === b.parent ? 1 : 1.5));

    treeLayout(root);

    // Create SVG
    this.svg = d3.select(this.container)
      .append('svg')
      .attr('width', width)
      .attr('height', height)
      .attr('class', 'tree-svg');

    this.g = this.svg.append('g')
      .attr('transform', `translate(${this.margin.left},${this.margin.top})`);

    // Draw links (skip links from virtual root)
    this.g.selectAll('.link')
      .data(root.links().filter(d => !d.source.data.isVirtualRoot))
      .join('path')
      .attr('class', 'tree-link')
      .attr('d', d => this.linkPath(d))
      .attr('fill', 'none')
      .attr('stroke', d => d.target.data.isExternal ? '#f59e0b' : '#94a3b8')
      .attr('stroke-width', 1.5)
      .attr('stroke-opacity', 0.6);

    // Draw nodes (skip virtual root)
    const nodes = this.g.selectAll('.node')
      .data(root.descendants().filter(d => !d.data.isVirtualRoot))
      .join('g')
      .attr('class', d => `tree-node ${d.data.explored ? 'explored' : 'unexplored'}`)
      .attr('transform', d => `translate(${d.y},${d.x})`)
      .style('cursor', 'pointer')
      .on('click', (event, d) => this.handleNodeClick(event, d));

    // Node circles
    nodes.append('circle')
      .attr('r', d => d.parent && d.parent.data.isVirtualRoot ? 8 : this.nodeRadius)
      .attr('fill', d => this.getNodeColor(d))
      .attr('stroke', d => d.data.id === this.selectedNodeId ? '#3b82f6' : '#475569')
      .attr('stroke-width', d => d.data.id === this.selectedNodeId ? 3 : 1.5);

    // Node labels
    nodes.append('text')
      .attr('dy', '0.31em')
      .attr('x', d => d.children && d.children.length > 0 ? -10 : 10)
      .attr('text-anchor', d => d.children && d.children.length > 0 ? 'end' : 'start')
      .attr('class', 'tree-label')
      .text(d => this.truncateText(d.data.name, 25))
      .attr('fill', '#1e293b')
      .attr('font-size', '10px')
      .attr('font-weight', d => d.parent && d.parent.data.isVirtualRoot ? 'bold' : 'normal')
      .clone(true).lower()
      .attr('stroke', 'white')
      .attr('stroke-width', 3);

    // Add tooltips
    nodes.append('title')
      .text(d => `${d.data.name}\n${d.data.url}\n${d.data.explored ? 'Explored' : 'Not explored'}\nChildren: ${(d.data.children || []).length}`);
  }

  convertToHierarchy(node) {
    return {
      id: node.id,
      name: node.text || this.getUrlLabel(node.url),
      url: node.url,
      explored: node.explored,
      isExternal: node.isExternal,
      children: (node.children || []).map(child => this.convertToHierarchy(child))
    };
  }

  getUrlLabel(url) {
    try {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname === '/' ? '' : urlObj.pathname;
      return urlObj.hostname + pathname;
    } catch {
      return url;
    }
  }

  truncateText(text, maxLength) {
    if (!text) return '';
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength - 3) + '...';
  }

  getNodeColor(d) {
    if (d.data.id === this.selectedNodeId) {
      return '#3b82f6'; // Blue for selected
    }
    if (d.data.isExternal) {
      return '#f59e0b'; // Amber for external
    }
    if (d.data.explored) {
      return '#10b981'; // Green for explored
    }
    return '#e2e8f0'; // Gray for unexplored
  }

  linkPath(d) {
    // Curved link path
    return `M${d.source.y},${d.source.x}
            C${(d.source.y + d.target.y) / 2},${d.source.x}
             ${(d.source.y + d.target.y) / 2},${d.target.x}
             ${d.target.y},${d.target.x}`;
  }

  handleNodeClick(event, d) {
    event.stopPropagation();
    this.selectedNodeId = d.data.id;
    
    if (this.onNodeClick) {
      this.onNodeClick({
        id: d.data.id,
        url: d.data.url,
        name: d.data.name,
        explored: d.data.explored,
        isExternal: d.data.isExternal,
        linkCount: d.data.linkCount
      });
    }

    // Re-render to update selection styling
    // We need to get the original tree data to re-render
  }

  setSelectedNode(nodeId) {
    this.selectedNodeId = nodeId;
  }

  setOnNodeClick(callback) {
    this.onNodeClick = callback;
  }
}

// Export for use in sidepanel
window.TreeVisualization = TreeVisualization;
