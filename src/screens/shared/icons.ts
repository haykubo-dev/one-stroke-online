const icons = {
  heart: '<path d="M12 21 3.5 12.5C-2 6 6 1 12 7c6-6 14-1 8.5 5.5Z"/>',
  hint: '<path d="M9 18h6m-5 4h4M8 15a7 7 0 1 1 8 0l-1 2H9Z"/>',
  undo: '<path d="M9 5 3 11l6 6M3 11h11a6 6 0 0 1 0 12"/>',
  gem: '<path d="M3 9 7 3h10l4 6-9 12ZM3 9h18M7 3l5 18 5-18"/>',
  profile: '<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>',
  home: '<path d="m3 10 9-8 9 8v11h-6v-7H9v7H3Z"/>',
  records: '<circle cx="12" cy="8" r="6"/><path d="m8 13-2 9 6-3 6 3-2-9"/>',
  shop: '<path d="M4 7h16l2 15H2ZM8 7V5a4 4 0 0 1 8 0v2"/>',
  settings: '<circle cx="12" cy="12" r="4"/><path d="m9 2 6 0 1 3 3 1 3 5-2 3v3l-5 4-3-1-3 1-5-4v-3l-2-3 3-5 3-1Z"/>',
};
export function icon(name: keyof typeof icons): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}
