import { formatErrors, type ContentError } from './content/parse.ts';

/** Sisältövirheiden ilmoitus. Maailma jatkaa viimeisimmällä toimivalla sisällöllä. */
export class ErrorBox {
  private readonly el: HTMLElement;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'error-box';
    this.el.hidden = true;
    document.body.append(this.el);
  }

  show(errors: ContentError[], keptOld: boolean): void {
    this.el.hidden = false;
    this.el.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = keptOld
      ? 'Sisältötiedostossa on virhe. Maailma näyttää edellisen toimivan version.'
      : 'Sisältötiedostossa on virhe, joten maailmaa ei voi ladata.';
    const body = document.createElement('pre');
    body.textContent = formatErrors(errors);
    this.el.append(title, body);
    console.error(`Sisältövirhe:\n${formatErrors(errors)}`);
  }

  hide(): void {
    this.el.hidden = true;
  }
}

export function showFatal(message: string): void {
  const el = document.createElement('div');
  el.className = 'error-box';
  el.textContent = message;
  document.body.append(el);
}

/** Aloitusruutu: tarvitaan, jotta hiiren voi lukita ja jotta lapsi näkee ohjeet. */
export function showStart(level: string, backend: string, touch: boolean, onStart: () => void): void {
  const el = document.createElement('div');
  el.className = 'start';
  const help = touch
    ? 'Paina sormella eteenpäin ja liu’uta kääntyäksesi.<br>Toinen sormi: vauhtia.'
    : 'W A S D liikkuu, hiiri kääntää.<br>Vedessä E ylös, Q alas. Shift: vauhtia.<br>1–9 hyppää paikasta toiseen, H mittarit.';
  el.innerHTML = `<h1>Lasten maailma</h1><p>${help}</p><button>Aloita</button><small>${level} · ${backend}</small>`;
  document.body.append(el);
  el.querySelector('button')!.addEventListener('click', () => {
    el.remove();
    onStart();
  });
}
