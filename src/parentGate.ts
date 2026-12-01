import { soundFX } from './audio';

export class ParentGateModal {
  private isOpen: boolean = false;

  open(onSuccess: () => void) {
    if (this.isOpen) return;
    this.isOpen = true;
    soundFX.playPop();

    // Generate random 1-digit multiplication
    const num1 = Math.floor(Math.random() * 6) + 3; // 3 to 8
    const num2 = Math.floor(Math.random() * 6) + 4; // 4 to 9
    const correctAnswer = num1 * num2;

    const modal = document.createElement('div');
    modal.id = 'parent-gate-modal';
    modal.className = 'fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4';
    modal.innerHTML = `
      <div class="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border-4 border-amber-300 text-center animate-bounce-short">
        <div class="text-4xl mb-2">🛡️</div>
        <h3 class="font-jua text-2xl text-slate-800 mb-1">Parental Gate</h3>
        <p class="text-xs text-slate-500 mb-4">To ensure a safe environment for kids, please solve the math problem below to continue.</p>
        
        <div class="bg-amber-50 rounded-2xl p-4 mb-4 border border-amber-200">
          <span class="font-jua text-3xl text-amber-900 tracking-widest">${num1} × ${num2} = ?</span>
        </div>

        <input id="gate-answer-input" type="number" placeholder="Enter answer" class="w-full text-center font-jua text-2xl p-3 border-2 border-amber-400 rounded-2xl mb-4 focus:outline-none focus:ring-4 focus:ring-amber-200" />
        
        <div class="flex gap-2">
          <button id="gate-cancel-btn" class="flex-1 py-3 bg-slate-100 hover:bg-slate-200 rounded-2xl font-jua text-slate-600 transition">
            Cancel
          </button>
          <button id="gate-submit-btn" class="flex-1 py-3 bg-amber-500 hover:bg-amber-600 active:scale-95 text-white rounded-2xl font-jua text-lg shadow transition">
            Confirm
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const input = modal.querySelector('#gate-answer-input') as HTMLInputElement;
    input?.focus();

    const closeModal = () => {
      modal.remove();
      this.isOpen = false;
    };

    modal.querySelector('#gate-cancel-btn')?.addEventListener('click', closeModal);
    modal.querySelector('#gate-submit-btn')?.addEventListener('click', () => {
      const val = parseInt(input.value, 10);
      if (val === correctAnswer) {
        soundFX.playSuccess();
        closeModal();
        onSuccess();
      } else {
        soundFX.playPop();
        input.value = '';
        input.placeholder = 'Try again';
        input.classList.add('border-rose-500');
      }
    });
  }
}

export const parentGate = new ParentGateModal();
