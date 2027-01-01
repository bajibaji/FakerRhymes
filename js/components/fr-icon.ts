import { LitElement, css, html } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import { ICONS, type IconName } from '../icons';

/**
 * `<fr-icon name="...">`：基于 Lit 的 Web Component 图标。
 * 使用 Shadow DOM 承载内联 `<svg>`，图标颜色跟随 `currentColor`，离线可用。
 */
export class FrIcon extends LitElement {
  static styles = css`
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1em;
      height: 1em;
      font-size: inherit;
      line-height: 1;
      vertical-align: -0.125em;
      color: inherit;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
  `;

  static properties = {
    name: { type: String },
  };

  declare name: IconName | '';

  constructor() {
    super();
    this.name = '';
  }

  render() {
    const markup = this.name && this.name in ICONS ? ICONS[this.name as IconName] : '';
    return html`<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      ${markup ? unsafeSVG(markup) : ''}
    </svg>`;
  }
}

if (!customElements.get('fr-icon')) {
  customElements.define('fr-icon', FrIcon);
}
