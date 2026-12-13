// 뷰 공간의 표면 기울기. 삼면 투사나 인스턴싱된 관절에도 별도 탄젠트 속성이 필요 없다.
// 높이는 월드 단위로 받고 픽셀보다 작은 요철의 반짝임은 제한한다.
export const RELIEF_GLSL = /* glsl */ `
vec3 aaRelief(vec3 n, vec3 p, float h) {
  vec3 dx = dFdx(p), dy = dFdy(p);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 grad = (dFdx(h) * r1 + dFdy(h) * r2) * sign(det) / max(abs(det), 1e-8);
  return normalize(n - grad * inversesqrt(1.0 + 5.0 * dot(grad, grad)));
}
`;

// 결정 속에 층이 다른 내포물, 성장선과 반사광을 겹친다. 기본색은 바깥에서 지정해 변이 색상을 보존한다.
export const MINERAL_GLSL = /* glsl */ `
vec3 aaMineral(vec3 p, vec3 n, vec3 eye, vec3 hue, float rim, float pixel) {
  vec3 ray = refract(-eye, n, 0.64);
  float cloud = aaNoise3(p * 2.6 + ray * 1.3);
  float fracture = aaNoise3(p * vec3(7.4, 4.3, 8.5) + 1.1 * ray + cloud);
  float seam = abs(fracture - 0.46);
  float glint = (1.0 - smoothstep(0.003, 0.024 + min(0.04, pixel), seam))
             * (1.0 - smoothstep(0.024, 0.12, pixel)) * smoothstep(0.48, 0.74, cloud);
  float core = smoothstep(0.2, 0.85, cloud);
  float flash = pow(max(dot(reflect(-eye,n), normalize(vec3(-0.45, 0.83, -0.32))), 0.0), 18.0);
  vec3 milk = mix(hue, vec3(0.68, 0.91, 1.0), 0.6);
  return hue * (0.06 + 0.66 * core * core) + milk * (0.87 * rim + glint * 0.34 + flash * 1.25
            + 0.48 * smoothstep(0.68, 0.91, fracture) * cloud);
}
`;
