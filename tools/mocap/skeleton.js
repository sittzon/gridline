// MediaPipe's 33 pose landmarks: their names and the lines drawn between them.
export const NAMES = ['nose', 'eye_in_l', 'eye_l', 'eye_out_l', 'eye_in_r', 'eye_r', 'eye_out_r', 'ear_l', 'ear_r', 'mouth_l', 'mouth_r',
  'shoulder_l', 'shoulder_r', 'elbow_l', 'elbow_r', 'wrist_l', 'wrist_r', 'pinky_l', 'pinky_r', 'index_l', 'index_r', 'thumb_l', 'thumb_r',
  'hip_l', 'hip_r', 'knee_l', 'knee_r', 'ankle_l', 'ankle_r', 'heel_l', 'heel_r', 'toe_l', 'toe_r'];
export const BONES = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [15, 17], [15, 19], [17, 19], [15, 21], [12, 14], [14, 16], [16, 18], [16, 20], [18, 20], [16, 22],
  [23, 25], [25, 27], [27, 29], [27, 31], [29, 31], [24, 26], [26, 28], [28, 30], [28, 32], [30, 32], [0, 2], [0, 5], [2, 7], [5, 8], [9, 10]];
// a frame's keypoints k: x, y in 1/10000 of the image's width and height, visibility in percent, 33 times over
export const N = 33;

// draws k over a picture of w x h shown at (ox, oy) scaled by s
export function drawSkeleton(ctx, k, w, h, ox, oy, s, color = '#f2c14e') {
  const P = (i) => [ox + (k[i * 3] / 1e4) * w * s, oy + (k[i * 3 + 1] / 1e4) * h * s, k[i * 3 + 2]];
  ctx.lineWidth = 3; ctx.strokeStyle = color; ctx.fillStyle = color;
  for (const [a, b] of BONES) {
    const A = P(a), B = P(b);
    if (A[2] < 40 || B[2] < 40) continue;
    ctx.globalAlpha = Math.min(A[2], B[2]) / 100;
    ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
  }
  for (let i = 0; i < N; i++) {
    const A = P(i);
    if (A[2] < 40) continue;
    ctx.globalAlpha = A[2] / 100;
    ctx.beginPath(); ctx.arc(A[0], A[1], 3.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
