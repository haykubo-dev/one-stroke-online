import { icon } from './icons';
import { mountResourceBar } from './ResourceBar';
export type MenuPage = 'home' | 'profile' | 'records' | 'shop' | 'settings';
export type MenuNavigation = (page: MenuPage) => void;
export function mountHeader(root: HTMLElement, onHome: () => void, onShop?: () => void, homeActive = false): void {
  const header = document.createElement('header');
  header.className = 'common-header';
  header.innerHTML = '<div class="common-brand" aria-label="One Stroke Online"><span>ONE STROKE</span><b>ONLINE</b></div><div class="common-resources"></div>';
  // Keep the existing exit action on screens without footer navigation.
  if (!homeActive) {
    const brand = header.querySelector<HTMLElement>('.common-brand')!;
    brand.setAttribute('role', 'button');
    brand.tabIndex = 0;
    brand.addEventListener('click', onHome);
    brand.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onHome(); }
    });
  }
  root.classList.add('common-shell');
  root.prepend(header);
  mountResourceBar(header.querySelector<HTMLElement>('.common-resources')!,onShop);
}
export function mountFooter(root: HTMLElement, active: MenuPage | null, navigate: MenuNavigation): void {
  const brand = root.querySelector<HTMLElement>('.common-header .common-brand');
  if (brand) {
    const staticBrand = brand.cloneNode(true) as HTMLElement;
    staticBrand.removeAttribute('role');
    staticBrand.removeAttribute('tabindex');
    brand.replaceWith(staticBrand);
  }
  const nav = document.createElement('nav'); nav.className = 'dash-nav common-footer'; nav.setAttribute('aria-label','Main navigation');
  for (const page of ['home','profile','records','shop','settings'] as const) {
    const button = document.createElement('button'); button.type = 'button';
    button.innerHTML = `${icon(page)}<span>${page.toUpperCase()}</span>`;
    if (page === active) { button.setAttribute('aria-current','page'); button.disabled = true; }
    button.addEventListener('click',()=>navigate(page)); nav.append(button);
  }
  // Preserve existing DOM nodes and their listeners; only the content scrolls.
  const content = document.createElement('div');
  content.className = 'common-content';
  for (const child of Array.from(root.childNodes)) {
    if (child instanceof HTMLElement && child.classList.contains('common-header')) continue;
    content.append(child);
  }
  root.classList.add('common-shell-with-footer');
  root.append(content, nav);
}
