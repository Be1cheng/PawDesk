/* PawDesk - mini keyboard layout, key labels and themes
 * SPDX-License-Identifier: GPL-3.0-only */
(function (root) {
  // A four-row 40% layout, in key units (15u per row).
  const TOP_LETTERS = [...'QWERTYUIOP'];
  const LETTER_WIDTH = 1.375;
  const ROWS = [
    [...TOP_LETTERS.map((name) => [name, 1.3125]), ['Backspace', 1.875]],
    [...Array.from('ASDFGHJKL', (name) => [name, LETTER_WIDTH]), ['Enter', 2.625]],
    [['Shift', 2.625], ...Array.from('ZXCVBNM', (name) => [name, LETTER_WIDTH]), ['Comma', LETTER_WIDTH], ['Period', LETTER_WIDTH]],
    [['Ctrl', 1.75], ['Meta', 1.75], ['Alt', 1.75], ['Space', 6.25], ['AltRight', 1.75], ['Fn', 1.75]],
  ];
  const ACCENT = new Set(['Enter', 'Space']);
  const MOD = new Set(['Backspace', 'Shift', 'Ctrl', 'Meta', 'Alt', 'AltRight', 'Fn']);

  // Fold the missing keys onto nearby caps. The flying labels still use the input name.
  const ALIAS = {
    __proto__: null,
    Escape: 'Q', Backquote: 'Q', Tab: 'Q', CapsLock: 'Shift',
    Minus: 'P', Equal: 'Backspace', BracketLeft: 'P', BracketRight: 'Backspace', Backslash: 'Backspace',
    Semicolon: 'L', Quote: 'Enter', Slash: 'Period', IntlBackslash: 'Z', IntlYen: 'Backspace', IntlRo: 'Period',
    ShiftRight: 'Shift', CtrlRight: 'Ctrl', MetaRight: 'Meta',
    F11: 'P', F12: 'Backspace', F23: 'P', F24: 'Backspace',
    Delete: 'Backspace', Insert: 'Backspace', Home: 'P', End: 'Fn', PageUp: 'Backspace', PageDown: 'Fn',
    PrintScreen: 'Backspace', ScrollLock: 'Fn', NumLock: 'Fn', Unknown: 'Fn',
    ArrowUp: 'Period', ArrowLeft: 'AltRight', ArrowDown: 'Fn', ArrowRight: 'Fn',
    NumpadMultiply: 'I', NumpadAdd: 'Backspace', NumpadSubtract: 'P', NumpadDecimal: 'Period', NumpadDivide: 'Period', NumpadEnter: 'Enter',
    NumpadEnd: 'Q', NumpadArrowDown: 'W', NumpadPageDown: 'E', NumpadArrowLeft: 'R', NumpadArrowRight: 'Y',
    NumpadHome: 'U', NumpadArrowUp: 'I', NumpadPageUp: 'O', NumpadInsert: 'P', NumpadDelete: 'Period',
  };
  TOP_LETTERS.forEach((name, i) => {
    const digit = (i + 1) % 10;
    ALIAS[digit] = name;
    ALIAS['Numpad' + digit] = name;
    ALIAS['F' + (i + 1)] = name;
    ALIAS['F' + (i + 13)] = name;
  });

  const LABEL = {
    __proto__: null,
    Backquote: '`', Minus: '-', Equal: '=', Backspace: 'Bksp', Tab: 'Tab', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    IntlBackslash: '\\', IntlYen: '¥', IntlRo: '\\',
    CapsLock: 'Caps', Semicolon: ';', Quote: "'", Enter: 'Enter', Shift: 'Shift', ShiftRight: 'Shift', Comma: ',', Period: '.', Slash: '/',
    Ctrl: 'Ctrl', CtrlRight: 'Ctrl', Alt: 'Alt', AltRight: 'Alt', Meta: 'Win', MetaRight: 'Win', Space: 'Space', Escape: 'Esc',
    Delete: 'Del', Insert: 'Ins', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn', PrintScreen: 'PrtSc',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', NumLock: 'Num', ScrollLock: 'ScrLk',
    NumpadMultiply: '*', NumpadAdd: '+', NumpadSubtract: '-', NumpadDecimal: '.', NumpadDivide: '/', NumpadEnter: 'Enter',
    NumpadArrowUp: '↑', NumpadArrowDown: '↓', NumpadArrowLeft: '←', NumpadArrowRight: '→',
    NumpadHome: 'Home', NumpadEnd: 'End', NumpadPageUp: 'PgUp', NumpadPageDown: 'PgDn', NumpadInsert: 'Ins', NumpadDelete: 'Del',
  };
  const MODIFIER_NAMES = { Ctrl: 'Ctrl', CtrlRight: 'Ctrl', Alt: 'Alt', AltRight: 'Alt', Shift: 'Shift', ShiftRight: 'Shift', Meta: 'Win', MetaRight: 'Win' };

  function keyFor(name) {
    return KEYS[name] || KEYS[ALIAS[name]] || (/^F\d+$/.test(name) ? KEYS.Backspace : KEYS.Space);
  }

  function labelFor(name) {
    if (LABEL[name]) return LABEL[name];
    if (/^Numpad\d$/.test(name)) return name.slice(6);
    return name;
  }

  const W = 15, R = ROWS.length;
  const KEYS = Object.create(null);
  const LIST = [];
  ROWS.forEach((row, r) => {
    let x = 0;
    row.forEach(([name, w]) => {
      // Rotate 180 degrees to face the cat, with the space bar nearest its paws.
      const u0 = 1 - (x + w) / W, u1 = 1 - x / W;
      const v0 = 1 - (r + 1) / R, v1 = 1 - r / R;
      const k = {
        name, u0, u1, v0, v1, u: (u0 + u1) / 2, v: (v0 + v1) / 2,
        accent: ACCENT.has(name), mod: MOD.has(name), row: r, legend: name === 'Space' ? '' : labelFor(name),
      };
      KEYS[name] = k;
      LIST.push(k);
      x += w;
    });
  });

  const THEMES = {
    __proto__: null,
    latte: {
      id: 'latte', effect: 'none',
      case: '#e7bd9f', caseTop: '#fff0d9', side: '#b98c70', line: '#755040', deck: '#ad8672', ear: '#efa5b0',
      key: '#fff1db', keySide: '#d2ad91', mod: '#c39a81', modSide: '#946954', modLegend: '#45291f',
      accent: '#f4a9bb', accentSide: '#bc7489', accentLegend: '#602a43',
      glow: '#ffdaab', legend: '#58392b',
      pad: '#8c6c57', padSide: '#6d5240', mouse: '#fffbf5', mouseSide: '#e6d7c3',
    },
    breathe: {
      id: 'breathe', effect: 'breathe', light: '#aee5ff',
      case: '#adcbe3', caseTop: '#eff8ff', side: '#779bb9', line: '#4e6782', deck: '#728da9', ear: '#efb4cb',
      key: '#f2f8ff', keySide: '#adc5dc', mod: '#b2cee6', modSide: '#809dbb', modLegend: '#2d455f',
      accent: '#9fe1ee', accentSide: '#62a7c0', accentLegend: '#214f64',
      glow: '#b9ebff', legend: '#354e69',
      pad: '#414d5c', padSide: '#262f3a', mouse: '#f0f5fa', mouseSide: '#afbdcc',
    },
    rgb: {
      id: 'rgb', effect: 'rgb',
      case: '#493653', caseTop: '#79648a', side: '#3f2e4a', line: '#2a1d32', deck: '#3a2945', ear: '#d685ae',
      key: '#514159', keySide: '#352a42', mod: '#6c5178', modSide: '#4c3857', modLegend: '#fff4fe',
      accent: '#e8a2cc', accentSide: '#a4648d', accentLegend: '#47253e',
      glow: '#f8b7f1', legend: '#fff4fa',
      pad: '#3c344d', padSide: '#242034', mouse: '#4c435e', mouseSide: '#30283d',
    },
    reactive: {
      id: 'reactive', effect: 'reactive', light: '#9affdb',
      case: '#b1c5a6', caseTop: '#edf5dd', side: '#819c80', line: '#50634b', deck: '#7b9680', ear: '#efb0b4',
      key: '#fbf6df', keySide: '#c7c9a9', mod: '#aec99f', modSide: '#7d9b77', modLegend: '#304932',
      accent: '#89dabc', accentSide: '#559c85', accentLegend: '#214f43',
      glow: '#a6fbd9', legend: '#3a4c34',
      pad: '#7e8d9e', padSide: '#636e7e', mouse: '#fafcfe', mouseSide: '#c8d1dc',
    },
    retro: {
      id: 'retro', effect: 'none',
      case: '#d6c3a0', caseTop: '#f8ecd3', side: '#a79276', line: '#665540', deck: '#9a8b77', ear: '#e8a493',
      key: '#f8ead1', keySide: '#c3ac8c', mod: '#b1afa7', modSide: '#7d7a75', modLegend: '#373331',
      accent: '#f2a168', accentSide: '#b96948', accentLegend: '#522b24',
      glow: '#ffd08c', legend: '#49382e',
      pad: '#7c7855', padSide: '#5d583b', mouse: '#f5e8c8', mouseSide: '#ab9270',
    },
    sakura: {
      id: 'sakura', effect: 'breathe', light: '#ffc7e4',
      case: '#efb5ca', caseTop: '#ffedf4', side: '#c884a2', line: '#87536e', deck: '#b57f9a', ear: '#ed9cb8',
      key: '#fff5fa', keySide: '#d9afc2', mod: '#f6c4d7', modSide: '#cc8ea9', modLegend: '#63344c',
      accent: '#ee8cb2', accentSide: '#ba608a', accentLegend: '#5a2541',
      glow: '#ffc2e1', legend: '#623951',
      pad: '#b87b98', padSide: '#95617c', mouse: '#fff9fc', mouseSide: '#e7bdcf',
    },
  };

  root.PawKeyboard = { ROWS, KEYS, LIST, THEMES, keyFor, labelFor, MODIFIER_NAMES };
})(typeof window !== 'undefined' ? window : globalThis);
