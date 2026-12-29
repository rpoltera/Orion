/** Whether version a, such as 2.10.0, comes after b. */
export default function isNewer(a, b) {
  const [left, right] = [a, b].map(version => String(version).split('.').map(Number));
  return (left.map((part, i) => part - (right[i] || 0)).find(Boolean) || 0) > 0;
}
