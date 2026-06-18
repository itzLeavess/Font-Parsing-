export type EasingName = "linear" | "easeIn" | "easeOut" | "easeInOut" | "quad" | "cubic" | "quart" | "quint";

export const applyEasing = (t: number, easing: EasingName) => {
  const value = Math.max(0, Math.min(1, t));
  if (easing === "easeIn") return value * value;
  if (easing === "easeOut") return 1 - Math.pow(1 - value, 2);
  if (easing === "easeInOut" || easing === "quad") {
    return value < 0.5 ? 2 * value * value : 1 - Math.pow(-2 * value + 2, 2) / 2;
  }
  if (easing === "cubic") return value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2;
  if (easing === "quart") return value < 0.5 ? 8 * value * value * value * value : 1 - Math.pow(-2 * value + 2, 4) / 2;
  if (easing === "quint") return value < 0.5 ? 16 * value * value * value * value * value : 1 - Math.pow(-2 * value + 2, 5) / 2;
  return value;
};
