/**
 * Symbols for ТКС and СИМРИС. The shapes come from the X11 font "fixed" 5x8,
 * which is in the public domain ("Public domain font.  Share and enjoy.").
 * Only Ё is redrawn: there it has no dots.
 */

export const GLYPH_WIDTH = 6;   // the last column is always empty
export const GLYPH_HEIGHT = 8;

const SYMBOLS =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~ЁАБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюяё«»№–—…¤°·×÷±≤≥≠←↑→↓█▒─│♥●○■';

/** Eight digits a symbol, one a row from the top; the bits are the columns, left to right. */
const ROWS = (
  '00000000044440400aaa0000aavavaa04eke5e4008a4a2008kk8kka004440000048888400844448000icuci00044v440' +
  '000006480000u000000004e402248gg004aaaa4004c444e00ci2cgu00u4c2ic004cku4400ugs2ic00cgsiic00u244880' +
  '0ciciic00ciie2c000cc0cc00066064802488420000u0u000842248004a2404069jlli860ciiuii00sisiis00ciggic0' +
  '0siiiis00ugsggu00ugsggg00cigmic00iiuiii00e4444e00e444k800ikokki00gggggu00iuuiii00iqummi00ciiiic0' +
  '0siisgg00ciiqmc20siisii00ci84ic00e4444400iiiiic00iiiicc00iiiuui00iiccii00hha44400u248gu00e8888e0' +
  '0gg842200e2222e004a000000000000u08400000000eiie00ggsiis000068860022eiie0000cmoc004a8s880000cie2c' +
  '0ggsiii0040c44e0020222a40ggisii00c4444e0000qlll0000siii0000ciic0000sisgg000eie22000kqgg00006c2c0' +
  '088s8a40000iiie0000aaa40000hlla0000icci0000iieic000u48u0684o486004444440o48684o00ak00000i0ugsgu0' +
  '0ciiuii00sgsiis00sisiis00uigggg00ckkkkui0ugsggu00llelll00ci42ic00iimqii0icimqii00ikokii006aaaai0' +
  '0iuuiii00iiuiii00ciiiic00uiiiii00siisgg00ciggic00e4444400iiie2s004elle400aa44aa00kkkkku20aaa6220' +
  '0lllllv00lllllv10s4655600hhpllp0088caac00s2e22s00iltlli00eiieii0000eiie00cgsiic0000ssis0000e8880' +
  '000eaiui000cmoc0000lell0000e62c0000imqi00icimqi0000iski00006aai0000hrll0000iuii0000ciic0000uiii0' +
  '000siisg00068860000e4440000iia480c44eae4000icci0000iiiu2000iie20000lllv0000lllv1000ocac0000iqmq0' +
  '000gsis0000c62c0000kqqk00006a6a00k0cmoc0000aka00000kak000omlmkn00000u0000000v000000000l000heaeh0' +
  '04a40000000040000000a4a00040e040004e40e0024842e0084248e0004ucu800048v84004el44400042v2400444le40' +
  'vvvvvvvvalalalal000v0000444444440avve44000evvve000ehhhe0000uuuu0'
);

const UNKNOWN = 'vhhhhhv0'; // an empty box

/** Rows of a symbol from the top, each a mask with the leftmost column in the highest of 5 bits. */
export function glyph(symbol: string): number[] {
  const i = SYMBOLS.indexOf(symbol);
  const rows = i < 0 ? UNKNOWN : ROWS.slice(i * GLYPH_HEIGHT, (i + 1) * GLYPH_HEIGHT);
  return [...rows].map((digit) => Number.parseInt(digit, 32));
}
