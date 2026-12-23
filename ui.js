// 2026-12-23 SillyTavern 1.19.1 と同じ言語設定・ブラウザー既定を使用。生成指示には適用しない。
const japanese = /^ja(?:-|$)/i.test(localStorage.getItem('language') || navigator.language || 'en');
export const ui = (ja, en) => japanese ? ja : en;
