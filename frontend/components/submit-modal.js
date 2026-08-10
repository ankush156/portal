(function() {
  const modalHTML = `
    <div class="submit-modal-overlay" id="submit-modal-overlay">
      <div class="submit-modal-box">
        <div class="submit-modal-header">
          <span class="submit-modal-header-icon">&#128221;</span> EXAM SUMMARY
        </div>
        <div class="submit-modal-body">
          
          <div class="submit-stats-grid">
            <div class="stat-badge"><span class="badge-square badge-purple" id="sm-total">0</span> Total Questions</div>
            <div class="stat-badge"><span class="badge-square badge-green" id="sm-answered">0</span> Answered</div>
            <div class="stat-badge"><span class="badge-square badge-red" id="sm-not-answered">0</span> Not Answered</div>
            <div class="stat-badge"><span class="badge-square badge-gray" id="sm-not-visited">0</span> Not Visited</div>
            <div class="stat-badge"><span class="badge-square badge-purple" id="sm-marked-review">0</span> Marked Review</div>
            <div class="stat-badge"><span class="badge-square badge-purple-green" id="sm-marked-answered">0</span> Marked & Ans</div>
          </div>
          
          <div class="submit-summary-box">
            <div class="submit-summary-left">
              <span style="font-size: 1.1rem;">&#9734;</span> Attempted
            </div>
            <div class="submit-summary-middle">
              Questions attempted: <strong id="sm-attempted-text">0 / 0</strong>
            </div>
            <div class="submit-summary-right">
              Time remaining: <strong id="sm-time-text">00:00</strong>
            </div>
          </div>
          
          <div class="submit-alert-warning" id="sm-warning-box">
            <div class="submit-alert-title">
              <span>&#9888;</span> You have unanswered questions!
            </div>
            <div class="submit-alert-text">
              <strong id="sm-warn-not-answered">0 questions</strong> are not answered and <strong id="sm-warn-not-visited">0 questions</strong> have not been visited.
              Unanswered questions will receive <strong>0 marks</strong> — no penalty applies. Are you sure you want to submit?
            </div>
          </div>
          
          <div class="submit-modal-footer">
            <button class="submit-btn-cancel" id="sm-btn-cancel">&#10094; Cancel</button>
            <button class="submit-btn-confirm" id="sm-btn-confirm">&#10003; Submit Now</button>
          </div>
          
          <div class="submit-modal-disclaimer">
            By submitting, you confirm that your answers are final. This action cannot be reversed.
          </div>
          
        </div>
      </div>
    </div>
  `;

  document.addEventListener("DOMContentLoaded", () => {
    document.body.insertAdjacentHTML('beforeend', modalHTML);
    
    const overlay = document.getElementById('submit-modal-overlay');
    const cancelBtn = document.getElementById('sm-btn-cancel');
    const confirmBtn = document.getElementById('sm-btn-confirm');
    let currentConfirmCallback = null;
    
    cancelBtn.addEventListener('click', () => {
      overlay.classList.remove('open');
      currentConfirmCallback = null;
    });
    
    confirmBtn.addEventListener('click', () => {
      if (currentConfirmCallback) {
        currentConfirmCallback();
      }
      overlay.classList.remove('open');
    });
    
    // Expose global function
    window.showSubmitModal = function(stats, onConfirm) {
      document.getElementById('sm-total').textContent = stats.total;
      document.getElementById('sm-answered').textContent = stats.answered;
      document.getElementById('sm-not-answered').textContent = stats.notAnswered;
      document.getElementById('sm-not-visited').textContent = stats.notVisited;
      document.getElementById('sm-marked-review').textContent = stats.markedReview;
      document.getElementById('sm-marked-answered').textContent = stats.markedAnswered;
      
      const attemptedCount = stats.answered + stats.markedAnswered;
      document.getElementById('sm-attempted-text').textContent = `${attemptedCount} / ${stats.total}`;
      document.getElementById('sm-time-text').textContent = stats.timeRemaining;
      
      const warningBox = document.getElementById('sm-warning-box');
      if (stats.notAnswered > 0 || stats.notVisited > 0 || stats.markedReview > 0) {
        warningBox.style.display = 'block';
        document.getElementById('sm-warn-not-answered').textContent = `${stats.notAnswered} questions`;
        document.getElementById('sm-warn-not-visited').textContent = `${stats.notVisited} questions`;
      } else {
        warningBox.style.display = 'none';
      }
      
      currentConfirmCallback = onConfirm;
      overlay.classList.add('open');
    };
  });
})();
