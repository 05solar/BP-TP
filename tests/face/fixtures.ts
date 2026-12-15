import sharp from 'sharp'

// 외부 인물 자료 없이 추론 경로를 점검하기 위한 도형 입력. 실인물 평가에는 사용하지 않는다.
export async function illustration(variant: 'a' | 'a-shift' | 'b' | 'blank') {
  const other = variant === 'b'
  const eye = `
    <path d="M12 -18 Q35 -34 66 -16 Q35 -24 12 -12" fill="#43281e"/>
    <path d="M13 1 Q34 -16 59 0 Q34 13 13 1" fill="white" stroke="#714438" stroke-width="2"/>
    <circle cx="35" cy="0" r="9" fill="#492e1e"/><circle cx="35" cy="0" r="5"/>
    <circle cx="33" cy="-3" r="2" fill="white"/>`
  const face = `
    <ellipse cy="9" rx="${other ? 94 : 81}" ry="116" fill="url(#skin)"/>
    <path d="M-80 -6 Q-120 -140 0 -125 Q105 -132 82 -2 L63 -60 Q0 -46 -62 -62Z" fill="#33241e"/>
    <g transform="scale(${other ? 1.24 : 1} 1)">${eye}<g transform="scale(-1 1)">${eye}</g></g>
    <path d="M0 0 L-13 36 Q-12 47 0 45 Q17 45 13 36Z" fill="#b97054" opacity=".48"/>
    <path d="M-13 40 Q-9 38 -4 42 M4 42 Q9 38 13 40" stroke="#663827" stroke-width="3"/>
    <path d="M-34 65 Q0 ${other ? 76 : 61} 34 65 Q0 93 -34 65" fill="#b44e48"/>
    <path d="M-34 65 Q0 74 34 65" stroke="#6f332d" stroke-width="2" fill="none"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640">
    <defs><radialGradient id="skin"><stop stop-color="#ffe3bd"/><stop offset="1" stop-color="${other ? '#985b41' : '#dc9674'}"/></radialGradient></defs>
    <rect width="640" height="640" fill="#dde4ef"/>
    <g transform="translate(320 315) rotate(${variant === 'a-shift' ? 6 : 0})">${variant === 'blank' ? '' : face}</g></svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}
