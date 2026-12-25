/**
 * [位置, 値] の点列を、コサインでなめらかにつないで読む関数を返す。
 * 魚の体の高さや幅を、頭から尾へ数点で指定するのに使う。
 * @param {Array<[number, number]>} points
 */
export function curve(points) {
  return (s) => {
    if (s <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [s1, v1] = points[i];
      const [s0, v0] = points[i - 1];
      if (s <= s1) {
        const k = (s - s0) / (s1 - s0);
        return v0 + (v1 - v0) * (0.5 - 0.5 * Math.cos(Math.PI * k));
      }
    }
    return points[points.length - 1][1];
  };
}
