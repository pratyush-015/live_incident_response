import { writeFileSync } from 'node:fs'
const plan = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="2200" height="1600" viewBox="0 0 2200 1600">
<defs><pattern id="parcel" width="238" height="154" patternUnits="userSpaceOnUse">
<rect width="238" height="154" fill="#e0e8de"/><path d="M0 0H238V154H0Z" stroke="#f7faf6" fill="none" stroke-width="11"/>
<path d="M19 18H139V74H19zM19 86H98V137H19zM110 85H139V137H110zM156 18H219V135H156z" fill="#cbd4d2" stroke="#becbc8" stroke-width="2"/></pattern>
<pattern id="parking" width="12" height="30" patternUnits="userSpaceOnUse"><path d="M0 0H12V20H0z" fill="#ccd5d6" stroke="#fafcfe" stroke-width="2"/></pattern>
<pattern id="stripes" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M4 0V20" stroke="#bccbd3" stroke-width="4"/></pattern></defs>
<rect width="2200" height="1600" fill="url(#parcel)"/>
<path d="M120 -50C720 420 1220 60 1510 245S1850 900 2300 710" fill="none" stroke="#c6dec4" stroke-width="170"/>
<path d="M120 -50C720 420 1220 60 1510 245S1850 900 2300 710" fill="none" stroke="#a3d1dc" stroke-width="85"/>
<rect x="581" y="413" width="1040" height="742" fill="#c9dfc7" rx="20"/>
<rect x="617" y="455" width="965" height="655" fill="#e3e8e7" rx="18"/>
<rect x="738" y="515" width="716" height="485" rx="14" fill="#d4dcde" stroke="#91a9b0" stroke-dasharray="6 4" stroke-width="3"/>
<rect x="644" y="874" width="80" height="216" fill="url(#parking)"/>
<rect x="1478" y="812" width="80" height="213" fill="url(#parking)"/>
<g font-family="Arial,sans-serif" text-anchor="middle">`,
]
const road = (path, w = 20) => {
  for (const [c, d] of [
    ['#bdc9c9', w + 4],
    ['#fbfcfa', w],
    ['#d2dcd8', 2],
  ])
    plan.push(
      `<path d="${path}" fill="none" stroke="${c}" stroke-width="${d}" ${d === 2 ? 'stroke-dasharray="12 13"' : ''} stroke-linejoin="round"/>`,
    )
}
const label = (x, y, text, sz = 15) =>
  plan.push(`<text x="${x}" y="${y}" fill="#445966" font-size="${sz}" font-weight="600">${text}</text>`)
road('M0 1190H2200', 47)
road('M70 370H1712Q1850 370 1940 450L2200 650', 36)
road('M540 0V1600M1660 0V1600', 31)
road('M540 486H1660M540 1045H1660M695 370V1190M1510 370V1190', 28)
road('M695 710H1510 M970 486V1045M1245 486V1045M1095 940V1190')
road('M620 1190V1330H1580V1190')
for (const [x, y, w, h, title] of [
  [760, 540, 177, 139, 'Warehouse A'],
  [1013, 540, 175, 140, 'Warehouse B'],
  [1010, 789, 177, 119, 'Warehouse C'],
  [760, 814, 174, 140, 'Loading bays'],
  [1283, 820, 127, 139, 'Utilities'],
  [807, 1058, 125, 36, 'Medical'],
  [1263, 1058, 158, 36, 'Site office'],
]) {
  plan.push(
    `<rect x="${x + 6}" y="${y + 6}" width="${w}" height="${h}" fill="#9dafb7"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#c4d1d9" stroke="#93a8b4" stroke-width="2"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#stripes)"/>`,
  )
  label(x + w / 2, y + h * 0.72, title, 16)
}
for (let i = 0; i < 4; i++) {
  const x = 1310 + (i % 2) * 88,
    y = 562 + Math.floor(i / 2) * 88
  plan.push(
    `<circle cx="${x + 4}" cy="${y + 4}" r="37" fill="#a6b5bd"/><circle cx="${x}" cy="${y}" r="36" stroke="#8e9fa7" stroke-width="3" fill="#f7faf8"/><circle cx="${x}" cy="${y}" r="30" stroke="#b2bfc3" fill="#d7e0e4"/>`,
  )
  label(x, y + 4, 'Tank ' + (i + 1), 14)
}
for (let i = 0; i < 50; i++) {
  const x = 626 + i * 18
  for (const y of [432, 1132])
    if (Math.abs(1095 - x) > 32 && Math.abs(x - 695) > 29 && Math.abs(x - 1510) > 28)
      plan.push(
        `<circle cx="${x}" cy="${y + (i % 3) * 4}" r="${9 + (i % 4)}" fill="#a7c7aa" opacity=".88"/>`,
      )
}
label(1096, 491, 'NORTH ACCESS', 14)
label(1095, 1124, 'South gate', 16)
label(800, 1196, 'SERVICE ROAD', 16)
label(620, 703, 'West gate')
label(1576, 703, 'East gate')
label(1450, 1049, 'DEPOT LANE', 13)
plan.push('</g></svg>')
writeFileSync('public/plan.svg', plan.join('\n'))
