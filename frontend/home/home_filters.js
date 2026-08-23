/**
 * home_filters.js
 * Handles the logic for the "More Filters" panel on the home page.
 */

document.addEventListener('DOMContentLoaded', () => {
  const toggleBtn = document.getElementById('toggle-filters-btn');
  const filtersPanel = document.getElementById('advanced-filters-panel');
  const askedInSelect = document.getElementById('filter-asked-in');
  const sourceSelect = document.getElementById('filter-source');

  // Toggle panel visibility
  toggleBtn.addEventListener('click', () => {
    const isHidden = filtersPanel.style.display === 'none';
    filtersPanel.style.display = isHidden ? 'block' : 'none';
    
    if (isHidden) {
      toggleBtn.classList.add('active');
    } else {
      toggleBtn.classList.remove('active');
    }
  });

  // Fetch metadata for dropdowns
  async function fetchFiltersMetadata() {
    try {
      const res = await fetch('/api/filters-metadata');
      if (!res.ok) throw new Error(`Filters API returned ${res.status}`);
      const data = await res.json();

      // Populate asked_in
      data.asked_in.forEach(val => {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = val;
        askedInSelect.appendChild(opt);
      });

      // Populate source
      data.source.forEach(val => {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = val;
        sourceSelect.appendChild(opt);
      });
    } catch (err) {
      console.error('Failed to fetch filters metadata:', err);
    }
  }

  fetchFiltersMetadata();
});

/**
 * Called by home.js when the "Generate test" button is clicked.
 * Gathers the current state of all advanced filters.
 * Returns an object with the filter keys mapping to their selected values (or null).
 */
window.getAdvancedFilters = function() {
  const getVal = (id) => {
    const val = document.getElementById(id).value;
    return val === "" ? null : val;
  };

  return {
    difficulty: getVal('filter-difficulty'),
    rating: getVal('filter-rating'),
    asked_in: getVal('filter-asked-in'),
    source: getVal('filter-source'),
    history: getVal('filter-history'),
    popularity: getVal('filter-popularity'),
  };
};
