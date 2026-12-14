import type { Box3, Plane, Vector3 } from 'three';

// 각 평면에 대해 상자에서 가장 안쪽인 꼭짓점을 택한다. 그림자가 -toSun 방향으로
// 뻗을 때 모든 평면을 동시에 통과할 수 있는 거리 구간이 남는 경우만 그린다.
export function shadowInView(box: Box3, planes: Plane[], toSun: Vector3): boolean {
  let near = 0, far = Infinity;
  const { min, max } = box;
  for (const plane of planes) {
    const n = plane.normal;
    const d = n.x * (n.x > 0 ? max.x : min.x) + n.y * (n.y > 0 ? max.y : min.y)
      + n.z * (n.z > 0 ? max.z : min.z) + plane.constant + 1; // 흔들림과 필터 여유
    const slope = n.dot(toSun);
    if (slope > 0) far = Math.min(far, d / slope);
    else if (slope < 0) near = Math.max(near, d / slope);
    else if (d < 0) return false;
    if (near > far) return false;
  }
  return true;
}
