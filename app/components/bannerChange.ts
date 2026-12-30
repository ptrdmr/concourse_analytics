// Light tones for contrast on the navy review banners.
export function bannerChange(value: number) {
  return value > 0 ? 'text-green-300' : value < 0 ? 'text-red-300' : 'text-white';
}
