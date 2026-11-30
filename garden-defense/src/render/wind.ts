/**
 * Shared wind uniforms. Every material created with a wind mode reads these,
 * so one `Wind` system drives all foliage, grass and flowers at once.
 */
export const windUniforms = {
  uWindTime: { value: 0 },
  uWindStrength: { value: 1 },
};
