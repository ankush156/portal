document.addEventListener('DOMContentLoaded', () => {
  const sidebarContainer = document.getElementById('sidebar-container');
  if (!sidebarContainer) return;

  const sidebarHTML = `
    <div class="sidebar-logo">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="margin-right: 8px;">
        <path d="M12 3L1 9L12 15L21 10.09V17H23V9L12 3ZM12 12.8L3.4 8.1L12 3.4L20.6 8.1L12 12.8Z" fill="#2EBD66"/>
      </svg>
      Test Portal
    </div>
    
    <div class="sidebar-section-title">LEARN</div>
    <nav class="sidebar-nav">
      <a href="/" class="nav-item" data-path="/">
        <span class="nav-icon">&#8962;</span> Home
      </a>
      <a href="/bookmarks" class="nav-item" data-path="/bookmarks">
        <span class="nav-icon">&#128278;</span> Bookmarks
      </a>
    </nav>

    <div class="sidebar-section-title">TESTS</div>
    <nav class="sidebar-nav">
      <a href="/revision" class="nav-item" data-path="/revision">
        <span class="nav-icon">&#8635;</span> Revision
      </a>
      <a href="/attempted" class="nav-item" data-path="/attempted">
        <span class="nav-icon">&#10003;</span> Attempted tests
      </a>
      <a href="/previous-year" class="nav-item" data-path="/previous-year">
        <span class="nav-icon">&#128197;</span> Previous year
      </a>
      <a href="/practice" class="nav-item" data-path="/practice">
        <span class="nav-icon">&#128214;</span> Practice
      </a>
      <a href="/mock-tests" class="nav-item" data-path="/mock-tests">
        <span class="nav-icon">&#128221;</span> Mock Tests
      </a>
      <a href="/hand-pick" class="nav-item" data-path="/hand-pick">
        <span class="nav-icon">&#9997;</span> Hand Pick
      </a>
    </nav>

    <div class="sidebar-spacer"></div>

    <nav class="sidebar-nav bottom-nav">
      <a href="#" class="nav-item">
        <span class="nav-icon">&#9881;</span> Settings
      </a>
      <a href="#" class="nav-item">
        <span class="nav-icon">&#63;</span> Support
      </a>
    </nav>
  `;

  sidebarContainer.innerHTML = sidebarHTML;

  // Set active class based on current path
  const currentPath = window.location.pathname;
  const navItems = sidebarContainer.querySelectorAll('.nav-item');
  
  navItems.forEach(item => {
    // Remove any pre-existing active class
    item.classList.remove('active');
    
    const itemPath = item.getAttribute('data-path');
    if (itemPath) {
      if (itemPath === '/' && currentPath === '/') {
        item.classList.add('active');
      } else if (itemPath !== '/' && currentPath.startsWith(itemPath)) {
        item.classList.add('active');
      }
    }
  });
});
