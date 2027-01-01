/** Time to move the pointer from a muscle onto its tooltip, in ms. */
const GRACE = 120;
const GAP = 8;
const MARGIN = 4;

const STYLE = `
  position: fixed; inset: auto; top: 0; left: 0; margin: 0; box-sizing: border-box; width: max-content;
  max-width: var(--mm-tooltip-max-width, 240px);
  padding: var(--mm-tooltip-padding, 5px 9px);
  border: var(--mm-tooltip-border, 0);
  border-radius: var(--mm-tooltip-radius, 6px);
  background: var(--mm-tooltip-background, #111827);
  color: var(--mm-tooltip-color, #fff);
  font: var(--mm-tooltip-font, 500 13px/1.35 system-ui, sans-serif);
  box-shadow: var(--mm-tooltip-shadow, 0 4px 14px rgb(0 0 0 / .25));
  white-space: pre-line; z-index: 2147483647;
`;

/**
 * One text bubble per map. It opens in the top layer where the browser has one,
 * so neither `overflow: hidden` around the map nor a dialog can cover it.
 */
export class Tooltip {
  private readonly node: HTMLDivElement;
  private readonly view: Window;
  private anchor?: () => DOMRect | undefined;
  private timer?: number;
  /** Every tree the map lives in, from its own shadow root out to the document. */
  private roots: (Document | ShadowRoot)[] = [];

  constructor(
    private readonly host: HTMLElement,
    private readonly svg: SVGSVGElement,
    id: string,
    private readonly onClose: () => void,
  ) {
    this.view = host.ownerDocument.defaultView!;
    this.node = host.ownerDocument.createElement('div');
    this.node.id = id;
    this.node.className = 'mm-tooltip';
    this.node.setAttribute('role', 'tooltip');
    this.node.setAttribute('popover', 'manual');
    this.node.style.cssText = STYLE;
    this.node.addEventListener('pointerenter', this.keep);
    this.node.addEventListener('pointerleave', this.leave);
  }

  /** Open at a muscle, or move there. */
  show(text: string, anchor: () => DOMRect | undefined): void {
    this.keep();
    this.anchor = anchor;
    if (!this.roots.length) this.open();
    this.write(text);
  }

  /** New text for the same muscle. A tooltip on its way out stays on its way out. */
  write(text: string): void {
    if (this.node.textContent !== text) this.node.textContent = text;
    this.place();
  }

  /** Close, or wait a moment in case the pointer is on its way to the text. */
  hide(wait = false): void {
    this.keep();
    if (!this.roots.length) return;
    if (wait) {
      this.timer = this.view.setTimeout(() => this.hide(), GRACE);
      return;
    }
    this.anchor = undefined;
    this.node.remove();
    for (const root of this.roots) root.removeEventListener('pointerdown', this.onPress, true);
    this.roots = [];
    this.host.ownerDocument.removeEventListener('keydown', this.onKey, true);
    this.view.removeEventListener('scroll', this.place, true);
    this.view.removeEventListener('resize', this.place);
    this.onClose();
  }

  private open(): void {
    this.host.append(this.node);
    this.node.showPopover?.();
    let root = this.host.getRootNode() as Document | ShadowRoot;
    this.roots = [root];
    while ('host' in root) this.roots.push(root = root.host.getRootNode() as Document | ShadowRoot);
    for (const each of this.roots) each.addEventListener('pointerdown', this.onPress, true);
    // Escape has to work wherever the focus is.
    this.host.ownerDocument.addEventListener('keydown', this.onKey, true);
    this.view.addEventListener('scroll', this.place, true);
    this.view.addEventListener('resize', this.place);
  }

  private readonly keep = (): void => this.view.clearTimeout(this.timer);
  private readonly leave = (): void => this.hide(true);

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') this.hide();
  };

  private readonly onPress = (event: Event): void => {
    // From outside, a press in a shadow tree looks like a press on its host. The
    // listener inside that tree knows better.
    if (this.roots.some((root) => 'host' in root && root.host === event.target)) return;
    const path = event.composedPath();
    if (!path.includes(this.node) && !path.includes(this.svg)) this.hide();
  };

  private readonly place = (): void => {
    const at = this.anchor?.();
    if (!at) return;
    const { clientWidth, clientHeight } = this.host.ownerDocument.documentElement;
    const { width, height } = this.node.getBoundingClientRect();
    const above = at.top - GAP - height;
    const top = above >= MARGIN ? above : Math.min(at.bottom + GAP, clientHeight - height - MARGIN);
    const left = at.left + at.width / 2 - width / 2;
    this.node.style.top = `${Math.max(MARGIN, top)}px`;
    this.node.style.left = `${Math.max(MARGIN, Math.min(left, clientWidth - width - MARGIN))}px`;
  };
}
