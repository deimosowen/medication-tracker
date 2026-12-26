import { useId } from 'react'
import { type Drug, type Pack, amountText } from '../shared/model'
import { accent } from './core'

// Количество жидкости в рисунке меняется вместе с остатком партии.
export function Bottle({
  drug,
  pack,
  level = 1,
  ampoule,
  mini = false,
}: {
  drug: Drug
  pack: Pack
  level?: number
  ampoule?: Pack
  mini?: boolean
}) {
  const prefix = useId().replace(/:/g, '')
  const id = (s: string) => prefix + s
  const url = (s: string) => `url(#${id(s)})`
  const mint = drug.color === 1
  const ink = accent(drug)
  const light = mint ? '#70e1cf' : '#85b9ff'
  const dark = mint ? '#075f58' : '#1745bd'
  const amt = amountText(pack.size)
  const liquidY = 176 - Math.min(1, Math.max(0, level)) * 107
  const stops = (list: string[]) =>
    list.map((c, i) => <stop key={i} offset={i / (list.length - 1)} stopColor={c} />)
  const glass =
    'M44 37Q41 52 26 58Q16 62 16 75L16 166Q16 183 30 185Q71 191 113 185Q128 183 128 166V75Q128 62 116 58Q100 51 99 37Z'
  const glass2 =
    'M46 39Q43 54 28 62Q21 65 21 77V163Q21 177 32 179Q72 185 111 179Q123 177 123 163V77Q123 65 114 62Q99 54 97 39Z'
  const amp =
    'M3 63L3 123Q3 129 9 130H24Q30 129 30 123V63Q30 57 23 48L20 41L20 30L23 22V10A6.5 8 0 0 0 10 10V22L13 30V41L10 48Q3 57 3 63Z'
  return (
    <svg className="bottleArt" viewBox={mini ? '37 2 187 222' : '0 0 254 234'} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id('metal')}>
          {stops(['#8998aa', '#f1f8fe', '#ccd8e2', '#f8fbff', '#b3c1cf', '#778598', '#dce9f5'])}
        </linearGradient>
        <linearGradient id={id('glass')}>
          {stops(['#8facc6', '#f5fbff', '#c6d7e5', '#f8fdff', '#d9e8f3', '#bacddf', '#eff8ff', '#849cb5'])}
        </linearGradient>
        <linearGradient id={id('glassSmall')}>
          {stops(['#9caec0', '#fff', '#dde9f3', '#f9fdff', '#b3c7d7', '#9eaec3'])}
        </linearGradient>
        <linearGradient id={id('body')}>
          {stops(['#aebfce', '#f7fbff', '#fff', '#fff', '#fcfeff', '#ecf2f7', '#cfdce8', '#b6cadd'])}
        </linearGradient>
        <linearGradient id={id('cap')}>{stops([dark, ink, light, ink, ink, dark, dark, ink])}</linearGradient>
        <linearGradient id={id('label')}>{stops([dark, ink, ink, ink, ink, dark])}</linearGradient>
        <linearGradient id={id('oil')} x2="1" y2=".3">
          {stops(['#cb9340', '#ffdd8a', '#fff2c7', '#f2ca78', '#ffd878', '#d0903b', '#ffe3a2'])}
        </linearGradient>
        <linearGradient id={id('shine')}>{stops(['#ffffff00', '#ffffffcf', '#ffffff00'])}</linearGradient>
        <filter id={id('sh')} x="-60%" y="-70%" width="260%" height="270%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <clipPath id={id('inside')}>
          <path d={glass2} />
        </clipPath>
        <pattern id={id('ribs')} width="3.1" height="17" patternUnits="userSpaceOnUse">
          <path d="M1 0V17" stroke="white" strokeOpacity=".22" strokeWidth="1.2" />
          <path d="M2 0V17" stroke="black" strokeOpacity=".12" strokeWidth=".65" />
        </pattern>
      </defs>
      <ellipse cx="136" cy="210" rx="73" ry="8" fill={dark} opacity=".18" filter={url('sh')} />
      {pack.kind === 'tablet' || pack.kind === 'piece' ? (
        <g transform="translate(57 20) rotate(12 72 102)">
          <rect x="12" y="37" width="122" height="154" rx="26" fill={url('body')} />
          <rect x="27" y="17" width="92" height="33" rx="5" fill={url('cap')} />
          <rect x="27" y="17" width="92" height="33" rx="5" fill={url('ribs')} />
          <path d="M12 86Q73 93 134 86v62Q73 155 12 148Z" fill={url('label')} />
          <text x="73" y="115" textAnchor="middle" fill="white" fontSize="12" fontWeight="650">
            {drug.name.slice(0, 14)}
          </text>
          <text x="73" y="132" textAnchor="middle" fill="white" fontSize="10">
            {amt} шт.
          </text>
          <g transform="translate(128 152) rotate(30)">
            <rect width="29" height="59" rx="14.5" fill="#b9c9de" />
            <rect x="-3" y="-3" width="29" height="59" rx="14.5" fill={url('body')} />
            <path d="M-3 27H26" stroke="#adbfd0" strokeWidth="2" />
          </g>
        </g>
      ) : (
        <>
          {pack.kind !== 'ampoule' && (
            <g
              transform={
                ampoule ? 'translate(42 20) rotate(-10 72 102)' : 'translate(59 19) rotate(12 72 102)'
              }
            >
              <path d={glass} fill={dark} opacity=".16" transform="translate(4 8)" filter={url('sh')} />
              <path d={glass} fill={url('glass')} stroke="#a9bed1" strokeWidth="1.7" />
              <path d={glass2} fill="#ffffff" opacity=".34" />
              <g clipPath={url('inside')}>
                <path
                  d={`M-6 ${liquidY - 9}L155 ${liquidY + 10}V186H-6Z`}
                  fill={url('oil')}
                  opacity={level > 0 ? '.88' : '0'}
                />
                {level > 0 && (
                  <path
                    d={`M-6 ${liquidY - 9}L155 ${liquidY + 10}`}
                    stroke="#b37c34"
                    strokeWidth="1.6"
                    opacity=".52"
                  />
                )}
                <path d="M32 65Q25 72 25 86V163Q26 177 36 178" stroke="#fff" strokeWidth="5" opacity=".72" />
                <path d="M111 64Q119 67 119 85V166" opacity=".7" stroke="#fff" strokeWidth="3" />
                <path d="M57 53L40 72V183" stroke="white" opacity=".3" strokeWidth="11" />
              </g>
              <path d="M21 179Q72 190 123 179" stroke="#fff" opacity=".82" strokeWidth="2.1" />
              <path d="M18 88V75Q18 61 39 58" stroke="#faffff" strokeWidth="2.2" />
              <path d="M40 43Q71 50 103 43" stroke="#879bad" strokeWidth="3.2" strokeOpacity=".6" />
              <path d="M41 14L41 40Q72 46 103 40V14Z" fill={url('metal')} stroke="#a0b0c0" />
              <path d="M41 34Q70 38 103 34M41 37Q70 42 103 37" stroke="#8797a9" strokeWidth="1.5" />
              <path d="M38 7C38 1 106 1 106 7V22Q106 28 72 28Q38 28 38 22Z" fill={url('cap')} />
              <path d="M38 8Q72 14 106 8V22Q72 29 38 22Z" fill={url('ribs')} />
              <ellipse cx="72" cy="7" rx="34" ry="4.8" fill={ink} />
              <ellipse cx="72" cy="6" rx="32" ry="3.5" fill={light} opacity=".68" />
              <path d="M42 25Q72 30 102 25" stroke={dark} strokeWidth="1.6" />
              <path
                d="M16 82Q72 92 128 82V159Q72 170 16 159Z"
                fill="#526984"
                opacity=".2"
                transform="translate(0 2)"
              />
              <path d="M16 80Q72 90 128 80V159Q72 169 16 159Z" fill={url('body')} />
              <path d="M16 80Q72 90 128 80V88Q72 98 16 88Z" fill={url('label')} />
              <path d="M16 144Q72 154 128 144V159Q72 169 16 159Z" fill={url('label')} />
              <path d="M36 100h7v7h-7zM33.5 102.5h12v2h-12z" fill={ink} />
              <path d="M48 103h14m-14 3h7" stroke={ink} strokeWidth="1.6" opacity=".65" />
              <text
                x="71"
                y="124"
                textAnchor="middle"
                fill="#24374d"
                fontSize={drug.name.length > 11 ? 10 : 13.6}
                fontWeight="720"
                letterSpacing="-.35"
              >
                {drug.name.slice(0, 15)}
              </text>
              <text x="71" y="138" textAnchor="middle" fill="#405368" fontSize="9.5" fontWeight="550">
                {amountText(pack.strength)} {drug.unit}/мл
              </text>
              <text x="72" y="160" fill="#fff" fontSize="9.5" fontWeight="650" textAnchor="middle">
                {amt} мл
              </text>
              <rect x="22" y="83" width="20" height="76" fill={url('shine')} opacity=".42" />
              <g stroke="#708196" opacity=".46">
                {Array.from({ length: 7 }, (_, i) => (
                  <path key={i} d={`M116 ${99 + i * 6}h${i % 2 ? 5 : 8}`} />
                ))}
              </g>
            </g>
          )}
          {(ampoule || pack.kind === 'ampoule') && (
            <g
              transform={
                pack.kind === 'ampoule'
                  ? 'translate(110 14) rotate(14 15 70) scale(1.48)'
                  : 'translate(169 61) rotate(12 15 70) scale(1.13)'
              }
            >
              <path d={amp} fill={url('glassSmall')} stroke="#96aabc" strokeWidth="1" />
              <path d="M6 80L27 78V123Q27 127 23 127H10Q6 127 6 123Z" fill={url('oil')} />
              <rect x="3" y="83" width="27" height="35" rx="2" fill={url('body')} />
              <path d="M3 87H30M3 114H30M12 31H21M11 27H22" stroke={ink} strokeWidth="2.4" />
              <text x="16" y="105" fontSize="7" fontWeight="650" fill="#344b60" textAnchor="middle">
                {amountText(ampoule?.size ?? pack.size)} мл
              </text>
              <path
                d="M14 8V20M14 46L7 62V124"
                stroke="white"
                strokeWidth="2.3"
                strokeLinecap="round"
                opacity=".82"
              />
              <circle cx="17" cy="38" r="2" fill={ink} />
            </g>
          )}
        </>
      )}
    </svg>
  )
}
