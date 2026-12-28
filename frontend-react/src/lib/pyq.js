export function startPaper(navigate, paper, section = '') {
  navigate('/previous-year/setup/' + encodeURIComponent(paper) + '?section=' + encodeURIComponent(section));
}
