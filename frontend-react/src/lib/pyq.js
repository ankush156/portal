import { apiFetch } from './api';

export async function startPaper(navigate, paper, section = '') {
  try {
    const { id } = await apiFetch('/api/pyq/start/' + encodeURIComponent(paper) +
      '?section=' + encodeURIComponent(section), { method: 'POST' });
    navigate('/tests/' + id);
  } catch (error) {
    window.alert(error.message);
  }
}
