/**
 * Parse a BodyParts3D parts list (tab-separated: concept id, representation id, en).
 * @param {string} text
 * @returns {Array<{conceptId: string, repId: string, name: string}>}
 */
export function parsePartsList(text) {
  return text
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [conceptId, repId, name] = line.split('\t');
      return { conceptId: conceptId.trim(), repId: repId.trim(), name: (name ?? '').trim() };
    });
}
