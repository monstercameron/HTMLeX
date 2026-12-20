/**
 * @module Attributes
 * @description Resolves HTMLeX's compact attributes and safe data attribute aliases.
 */

const ATTRIBUTE_ALIASES = Object.freeze({
  target: ['data-htmlex-target'],
  onerror: ['data-htmlex-error-target', 'data-htmlex-onerror'],
  onbefore: ['data-htmlex-onbefore', 'data-htmlex-before'],
  onbeforeswap: ['data-htmlex-onbeforeswap', 'data-htmlex-before-swap'],
  onafterswap: ['data-htmlex-onafterswap', 'data-htmlex-after-swap'],
  onafter: ['data-htmlex-onafter', 'data-htmlex-after'],
});

/**
 * getHTMLeXAttribute returns the data alias when present, otherwise the compact attribute.
 * Aliases take precedence so native attributes such as form[target] can retain browser behavior.
 * @param {Element | null | undefined} element - The element to inspect.
 * @param {string} attributeName - The compact HTMLeX attribute name.
 * @returns {string | null} The effective value, or null when absent.
 */
export function getHTMLeXAttribute(element, attributeName) {
  const name = String(attributeName || '').toLowerCase();
  for (const alias of ATTRIBUTE_ALIASES[name] || []) {
    try {
      if (element?.hasAttribute?.(alias)) return element.getAttribute(alias);
    } catch {
      return null;
    }
  }
  try {
    return element?.getAttribute?.(attributeName) ?? null;
  } catch {
    return null;
  }
}

/**
 * hasHTMLeXAttribute checks the compact name and its supported data aliases.
 * @param {Element | null | undefined} element - The element to inspect.
 * @param {string} attributeName - The compact HTMLeX attribute name.
 * @returns {boolean} Whether an effective spelling is present.
 */
export function hasHTMLeXAttribute(element, attributeName) {
  const name = String(attributeName || '').toLowerCase();
  for (const alias of ATTRIBUTE_ALIASES[name] || []) {
    try {
      if (element?.hasAttribute?.(alias)) return true;
    } catch {
      return false;
    }
  }
  try {
    return Boolean(element?.hasAttribute?.(attributeName));
  } catch {
    return false;
  }
}

/**
 * getHTMLeXAttributeAliases lists the safe attribute spellings for an HTMLeX name.
 * @param {string} attributeName - The compact HTMLeX attribute name.
 * @returns {string[]} Alias names.
 */
export function getHTMLeXAttributeAliases(attributeName) {
  return [...(ATTRIBUTE_ALIASES[String(attributeName || '').toLowerCase()] || [])];
}
