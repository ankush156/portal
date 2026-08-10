(function() {
  const modalHTML = `
    <div class="report-modal-overlay" id="report-modal-overlay">
      <div class="report-modal-content">
        <div class="report-modal-header">
          <h3>Report Question</h3>
          <button class="report-modal-close" id="report-modal-close">×</button>
        </div>
        <div class="report-modal-body">
          <select class="report-select" id="report-reason">
            <option value="" disabled selected>Please Select Reason</option>
            <option value="Wrong Question">Wrong Question</option>
            <option value="Wrong Answer">Wrong Answer</option>
            <option value="Formatting Issue">Formatting Issue</option>
            <option value="No Solution">No Solution</option>
          </select>
          <textarea class="report-textarea" id="report-comments" placeholder="Please enter your comments here..."></textarea>
          <div class="report-error" id="report-error"></div>
          <button class="report-submit-btn" id="report-submit-btn">Submit</button>
        </div>
      </div>
    </div>
  `;

  document.addEventListener("DOMContentLoaded", () => {
    document.body.insertAdjacentHTML('beforeend', modalHTML);

    const overlay = document.getElementById('report-modal-overlay');
    const closeBtn = document.getElementById('report-modal-close');
    const submitBtn = document.getElementById('report-submit-btn');
    const reasonSelect = document.getElementById('report-reason');
    const commentsArea = document.getElementById('report-comments');
    const errorBox = document.getElementById('report-error');

    let currentQuestionId = null;

    window.showReportModal = function(questionId) {
      currentQuestionId = questionId;
      reasonSelect.value = '';
      commentsArea.value = '';
      errorBox.classList.remove('visible');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit';
      overlay.classList.add('open');
    };

    function closeModal() {
      overlay.classList.remove('open');
      currentQuestionId = null;
    }

    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });

    submitBtn.addEventListener('click', async () => {
      if (!currentQuestionId) return;
      const reason = reasonSelect.value;
      if (!reason) {
        errorBox.textContent = 'Please select a reason.';
        errorBox.classList.add('visible');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting...';
      errorBox.classList.remove('visible');

      try {
        const res = await fetch('/api/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question_id: currentQuestionId,
            reason: reason,
            comments: commentsArea.value.trim()
          })
        });

        if (!res.ok) throw new Error('Failed to submit report');
        
        // Success
        alert('Report submitted successfully.');
        if (window.onReportSubmitted) {
          window.onReportSubmitted(currentQuestionId);
        }
        closeModal();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.classList.add('visible');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Submit';
      }
    });
  });
})();
