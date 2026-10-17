// Line-for-line BigInt port of program/programs/leanpaper/src/math/curve.rs (SPEC 3.3 and 3.4), plus the keeper-side
// float fold of SPEC 3.2. BigInt `/` truncates toward zero (the spec's tdiv) and `>>` floors, as Rust i128 and
// spec_numbers.py do. Floats exist only in the fold at the bottom, before the ppm rounding.
import { bandEdge, carveIfLost, feeWinI } from "./fees.ts";

export const PPM = 1_000_000n;
export const YEAR = 31_536_000n;
export const Q_MAX_PPM = 980_000n;
export const ENVELOPE_WIDEN_PPM = 100_000n;
export const RATE_LIMIT_CAP_S = 1_000n;

const ONE = 1n << 32n;

// N(-8 + i/64) * 2^32, i in 0..=1024: the same literals as ntab.rs.
export const NTAB: bigint[] = [
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 2, 2,
  2, 2, 2, 3, 3, 3, 3, 4,
  4, 5, 5, 6, 6, 7, 8, 8,
  9, 10, 11, 12, 13, 15, 16, 17,
  19, 21, 23, 25, 28, 30, 33, 36,
  40, 44, 48, 52, 57, 62, 68, 75,
  82, 89, 97, 106, 116, 127, 138, 151,
  164, 179, 196, 213, 232, 253, 276, 300,
  327, 356, 387, 421, 458, 498, 541, 588,
  639, 694, 754, 819, 889, 964, 1046, 1135,
  1231, 1335, 1447, 1568, 1699, 1841, 1994, 2159,
  2337, 2529, 2736, 2960, 3201, 3461, 3741, 4043,
  4368, 4719, 5096, 5502, 5939, 6409, 6915, 7459,
  8044, 8673, 9349, 10075, 10855, 11693, 12592, 13557,
  14593, 15704, 16896, 18174, 19544, 21013, 22586, 24272,
  26077, 28011, 30080, 32295, 34664, 37199, 39910, 42809,
  45907, 49218, 52755, 56534, 60568, 64876, 69474, 74380,
  79615, 85197, 91150, 97497, 104260, 111467, 119145, 127321,
  136027, 145294, 155157, 165651, 176813, 188683, 201304, 214719,
  228975, 244120, 260207, 277290, 295426, 314674, 335100, 356768,
  379749, 404118, 429950, 457328, 486337, 517066, 549609, 584066,
  620540, 659139, 699978, 743175, 788856, 837152, 888201, 942144,
  999134, 1059328, 1122889, 1189990, 1260811, 1335539, 1414372, 1497514,
  1585180, 1677592, 1774985, 1877601, 1985695, 2099530, 2219383, 2345541,
  2478304, 2617982, 2764900, 2919396, 3081821, 3252540, 3431933, 3620394,
  3818335, 4026180, 4244372, 4473370, 4713651, 4965709, 5230057, 5507226,
  5797768, 6102253, 6421272, 6755437, 7105383, 7471765, 7855260, 8256572,
  8676424, 9115567, 9574774, 10054845, 10556605, 11080907, 11628628, 12200676,
  12797986, 13421519, 14072270, 14751260, 15459542, 16198199, 16968345, 17771127,
  18607724, 19479347, 20387241, 21332685, 22316991, 23341506, 24407614, 25516730,
  26670309, 27869841, 29116852, 30412903, 31759596, 33158566, 34611490, 36120079,
  37686084, 39311292, 40997531, 42746665, 44560598, 46441270, 48390661, 50410789,
  52503710, 54671518, 56916343, 59240354, 61645758, 64134798, 66709752, 69372937,
  72126702, 74973434, 77915552, 80955511, 84095798, 87338932, 90687463, 94143973,
  97711073, 101391402, 105187629, 109102446, 113138573, 117298753, 121585752, 126002359,
  130551380, 135235641, 140057987, 145021275, 150128378, 155382181, 160785577, 166341470,
  172052769, 177922387, 183953242, 190148249, 196510323, 203042375, 209747308, 216628019,
  223687392, 230928298, 238353592, 245966111, 253768671, 261764063, 269955053, 278344379,
  286934745, 295728821, 304729240, 313938596, 323359439, 332994273, 342845553, 352915683,
  363207012, 373721831, 384462372, 395430801, 406629220, 418059660, 429724081, 441624367,
  453762323, 466139673, 478758059, 491619034, 504724062, 518074515, 531671668, 545516701,
  559610690, 573954610, 588549330, 603395609, 618494098, 633845333, 649449733, 665307604,
  681419127, 697784365, 714403254, 731275607, 748401109, 765779313, 783409645, 801291395,
  819423723, 837805651, 856436066, 875313718, 894437218, 913805041, 933415517, 953266842,
  973357067, 993684104, 1014245725, 1035039559, 1056063096, 1077313684, 1098788533, 1120484711,
  1142399148, 1164528638, 1186869836, 1209419260, 1232173297, 1255128198, 1278280082, 1301624942,
  1325158638, 1348876908, 1372775364, 1396849496, 1421094676, 1445506159, 1470079085, 1494808486,
  1519689280, 1544716286, 1569884217, 1595187688, 1620621219, 1646179238, 1671856086, 1697646017,
  1723543207, 1749541754, 1775635683, 1801818950, 1828085449, 1854429013, 1880843416, 1907322386,
  1933859599, 1960448693, 1987083264, 2013756880, 2040463074, 2067195362, 2093947235, 2120712174,
  2147483648, 2174255122, 2201020061, 2227771934, 2254504222, 2281210416, 2307884032, 2334518603,
  2361107697, 2387644910, 2414123880, 2440538283, 2466881847, 2493148346, 2519331613, 2545425542,
  2571424089, 2597321279, 2623111210, 2648788058, 2674346077, 2699779608, 2725083079, 2750251010,
  2775278016, 2800158810, 2824888211, 2849461137, 2873872620, 2898117800, 2922191932, 2946090388,
  2969808658, 2993342354, 3016687214, 3039839098, 3062793999, 3085548036, 3108097460, 3130438658,
  3152568148, 3174482585, 3196178763, 3217653612, 3238904200, 3259927737, 3280721571, 3301283192,
  3321610229, 3341700454, 3361551779, 3381162255, 3400530078, 3419653578, 3438531230, 3457161645,
  3475543573, 3493675901, 3511557651, 3529187983, 3546566187, 3563691689, 3580564042, 3597182931,
  3613548169, 3629659692, 3645517563, 3661121963, 3676473198, 3691571687, 3706417966, 3721012686,
  3735356606, 3749450595, 3763295628, 3776892781, 3790243234, 3803348262, 3816209237, 3828827623,
  3841204973, 3853342929, 3865243215, 3876907636, 3888338076, 3899536495, 3910504924, 3921245465,
  3931760284, 3942051613, 3952121743, 3961973023, 3971607857, 3981028700, 3990238056, 3999238475,
  4008032551, 4016622917, 4025012243, 4033203233, 4041198625, 4049001185, 4056613704, 4064038998,
  4071279904, 4078339277, 4085219988, 4091924921, 4098456973, 4104819047, 4111014054, 4117044909,
  4122914527, 4128625826, 4134181719, 4139585115, 4144838918, 4149946021, 4154909309, 4159731655,
  4164415916, 4168964937, 4173381544, 4177668543, 4181828723, 4185864850, 4189779667, 4193575894,
  4197256223, 4200823323, 4204279833, 4207628364, 4210871498, 4214011785, 4217051744, 4219993862,
  4222840594, 4225594359, 4228257544, 4230832498, 4233321538, 4235726942, 4238050953, 4240295778,
  4242463586, 4244556507, 4246576635, 4248526026, 4250406698, 4252220631, 4253969765, 4255656004,
  4257281212, 4258847217, 4260355806, 4261808730, 4263207700, 4264554393, 4265850444, 4267097455,
  4268296987, 4269450566, 4270559682, 4271625790, 4272650305, 4273634611, 4274580055, 4275487949,
  4276359572, 4277196169, 4277998951, 4278769097, 4279507754, 4280216036, 4280895026, 4281545777,
  4282169310, 4282766620, 4283338668, 4283886389, 4284410691, 4284912451, 4285392522, 4285851729,
  4286290872, 4286710724, 4287112036, 4287495531, 4287861913, 4288211859, 4288546024, 4288865043,
  4289169528, 4289460070, 4289737239, 4290001587, 4290253645, 4290493926, 4290722924, 4290941116,
  4291148961, 4291346902, 4291535363, 4291714756, 4291885475, 4292047900, 4292202396, 4292349314,
  4292488992, 4292621755, 4292747913, 4292867766, 4292981601, 4293089695, 4293192311, 4293289704,
  4293382116, 4293469782, 4293552924, 4293631757, 4293706485, 4293777306, 4293844407, 4293907968,
  4293968162, 4294025152, 4294079095, 4294130144, 4294178440, 4294224121, 4294267318, 4294308157,
  4294346756, 4294383230, 4294417687, 4294450230, 4294480959, 4294509968, 4294537346, 4294563178,
  4294587547, 4294610528, 4294632196, 4294652622, 4294671870, 4294690006, 4294707089, 4294723176,
  4294738321, 4294752577, 4294765992, 4294778613, 4294790483, 4294801645, 4294812139, 4294822002,
  4294831269, 4294839975, 4294848151, 4294855829, 4294863036, 4294869799, 4294876146, 4294882099,
  4294887681, 4294892916, 4294897822, 4294902420, 4294906728, 4294910762, 4294914541, 4294918078,
  4294921389, 4294924487, 4294927386, 4294930097, 4294932632, 4294935001, 4294937216, 4294939285,
  4294941219, 4294943024, 4294944710, 4294946283, 4294947752, 4294949122, 4294950400, 4294951592,
  4294952703, 4294953739, 4294954704, 4294955603, 4294956441, 4294957221, 4294957947, 4294958623,
  4294959252, 4294959837, 4294960381, 4294960887, 4294961357, 4294961794, 4294962200, 4294962577,
  4294962928, 4294963253, 4294963555, 4294963835, 4294964095, 4294964336, 4294964560, 4294964767,
  4294964959, 4294965137, 4294965302, 4294965455, 4294965597, 4294965728, 4294965849, 4294965961,
  4294966065, 4294966161, 4294966250, 4294966332, 4294966407, 4294966477, 4294966542, 4294966602,
  4294966657, 4294966708, 4294966755, 4294966798, 4294966838, 4294966875, 4294966909, 4294966940,
  4294966969, 4294966996, 4294967020, 4294967043, 4294967064, 4294967083, 4294967100, 4294967117,
  4294967132, 4294967145, 4294967158, 4294967169, 4294967180, 4294967190, 4294967199, 4294967207,
  4294967214, 4294967221, 4294967228, 4294967234, 4294967239, 4294967244, 4294967248, 4294967252,
  4294967256, 4294967260, 4294967263, 4294967266, 4294967268, 4294967271, 4294967273, 4294967275,
  4294967277, 4294967279, 4294967280, 4294967281, 4294967283, 4294967284, 4294967285, 4294967286,
  4294967287, 4294967288, 4294967288, 4294967289, 4294967290, 4294967290, 4294967291, 4294967291,
  4294967292, 4294967292, 4294967293, 4294967293, 4294967293, 4294967293, 4294967294, 4294967294,
  4294967294, 4294967294, 4294967294, 4294967295, 4294967295, 4294967295, 4294967295, 4294967295,
  4294967295, 4294967295, 4294967295, 4294967295, 4294967295, 4294967295, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296, 4294967296,
  4294967296,
].map(BigInt);

export type Side = "Above" | "Below";
export type Refusal =
  | "OutsideLadder"
  | "OutsideBand"
  | "EnvelopeFail"
  | "MidNotMonotone"
  | "RowOverOne"
  | "WOverMax"
  | "RateLimit";

export function isqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/** ln(f / k) in Q32 by 2 atanh(z); null when |z| > 0.35. */
export function lnRatio(f: bigint, k: bigint): bigint | null {
  const z = ((f - k) << 32n) / (f + k);
  if ((z < 0n ? -z : z) > (ONE * 35n) / 100n) return null;
  const z2 = (z * z) >> 32n;
  let term = z;
  let s = z;
  for (const n of [3n, 5n, 7n, 9n]) {
    term = (term * z2) >> 32n;
    s += term / n;
  }
  return 2n * s;
}

export function nCdf(dq: bigint): bigint {
  const x = dq + 8n * ONE;
  if (x <= 0n) return 0n;
  if (x >= 16n * ONE) return 1n << 32n;
  const i = Number(x >> 26n);
  const frac = x & ((1n << 26n) - 1n);
  return NTAB[i] + (((NTAB[i + 1] - NTAB[i]) * frac) >> 26n);
}

/** null when lnRatio is null; the envelope then takes 1 << 32 if k < f else 0. */
export function pAboveQ32(f: bigint, k: bigint, sigmaBp: bigint, secs: bigint): bigint | null {
  const sig = (sigmaBp << 32n) / 10_000n;
  const v2q64 = (sig * sig * secs) / YEAR;
  const v = isqrt(v2q64);
  const v2 = v2q64 >> 32n;
  if (v === 0n) return f > k ? 1n << 32n : 0n;
  const ln = lnRatio(f, k);
  if (ln === null) return null;
  return nCdf(((ln - v2 / 2n) << 32n) / v);
}

export function sigmaStarBp(k: bigint, s: bigint, secs: bigint): bigint | null {
  const ln = lnRatio(k, s);
  if (ln === null || ln <= 0n) return null;
  const tauQ32 = (secs << 32n) / YEAR;
  const sigmaQ32 = isqrt((((2n * ln) << 32n) / tauQ32) << 32n);
  return (sigmaQ32 * 10_000n + (1n << 31n)) >> 32n;
}

/** [lo, hi] in ppm over sigma in {1,500 bp, 15,000 bp} plus sigma_star when k > s, widened by ENVELOPE_WIDEN_PPM. */
export function envelopePpm(s: bigint, k: bigint, tauS: bigint): [bigint, bigint] {
  const sigs = [1_500n, 15_000n];
  if (k > s) {
    const star = sigmaStarBp(k, s, tauS);
    if (star !== null && star >= 1_500n && star <= 15_000n) sigs.push(star);
  }
  const ps = sigs.map((sb) => pAboveQ32(s, k, sb, tauS) ?? (k < s ? 1n << 32n : 0n));
  const lo = (ps.reduce((a, b) => (b < a ? b : a)) * PPM) >> 32n;
  const hi = -((-(ps.reduce((a, b) => (b > a ? b : a)) * PPM)) >> 32n);
  const loW = lo - ENVELOPE_WIDEN_PPM;
  const hiW = hi + ENVELOPE_WIDEN_PPM;
  return [loW < 0n ? 0n : loW, hiW > PPM ? PPM : hiW];
}

/** Q16 ladder index of strike kU at the sticky moneyness x = kU * sRef / s. */
export function ladderT(kU: bigint, sRef: bigint, s: bigint, baseU: bigint, stepU: bigint): bigint | Refusal {
  const x = (kU * sRef) / s;
  if (baseU > x) return "OutsideLadder";
  const t = ((x - baseU) * 65_536n) / stepU;
  if (t > 63n << 16n) return "OutsideLadder";
  return t;
}

export function lerp(a: bigint[], t: bigint): bigint {
  const j0 = Number(t >> 16n);
  const f = t & 0xffffn;
  if (j0 === 63) return a[63];
  // BigInt `/` truncates toward zero: the spec's tdiv.
  return a[j0] + ((a[j0 + 1] - a[j0]) * f) / 65_536n;
}

export type Quote = {
  pMid: bigint;
  w: bigint;
  pSide: bigint;
  q: bigint;
  y: bigint;
  feeWinI: bigint;
  net: bigint;
  bandEdge: bigint;
  carveIfLost: bigint;
  b: bigint;
};

/** A quote with the envelope it passed. */
export type Priced = { quote: Quote; lo: bigint; hi: bigint };

export type Curve = { mid: bigint[]; w: bigint[]; sRef: bigint; baseU: bigint; stepU: bigint };
export type Terms = { pMinPpm: bigint; pMaxPpm: bigint; fWinPpm: bigint; cLossPpm: bigint };

const pSideOf = (pMid: bigint, side: Side): bigint => (side === "Above" ? pMid : PPM - pMid);

/** The q, Y, fee_win_i, net, band_edge, carve_if_lost and b lines of SPEC 3.3. */
export function quote(
  pMid: bigint,
  w: bigint,
  side: Side,
  stake: bigint,
  fWinPpm: bigint,
  cLossPpm: bigint,
): Quote | Refusal {
  const pSide = pSideOf(pMid, side);
  const q = pSide + w;
  if (q > Q_MAX_PPM) return "OutsideBand";
  const y = (stake * PPM) / q;
  const fee = feeWinI(fWinPpm, y, stake);
  const band = bandEdge(stake, pSide, y);
  const carve = carveIfLost(cLossPpm, stake);
  return { pMid, w, pSide, q, y, feeWinI: fee, net: y - fee, bandEdge: band, carveIfLost: carve, b: carve + band };
}

/** SPEC 3.3 in order: ladder position, lerp, listing band, envelope, then the quote lines. s is the push spot. */
export function price(
  curve: Curve,
  terms: Terms,
  s: bigint,
  tauS: bigint,
  side: Side,
  j: number,
  stake: bigint,
): Priced | Refusal {
  const kU = curve.baseU + BigInt(j) * curve.stepU;
  const t = ladderT(kU, curve.sRef, s, curve.baseU, curve.stepU);
  if (typeof t === "string") return t;
  const pMid = lerp(curve.mid, t);
  const w = lerp(curve.w, t);
  const pSide = pSideOf(pMid, side);
  if (pSide < terms.pMinPpm || pSide > terms.pMaxPpm) return "OutsideBand";
  const [lo, hi] = envelopePpm(s, kU, tauS);
  if (pMid < lo || pMid > hi) return "EnvelopeFail";
  const q = quote(pMid, w, side, stake, terms.fWinPpm, terms.cLossPpm);
  if (typeof q === "string") return q;
  return { quote: q, lo, hi };
}

export function rateLimitAllowed(rateLimitPpm: bigint, elapsed: bigint): bigint {
  return (rateLimitPpm * (elapsed < RATE_LIMIT_CAP_S ? elapsed : RATE_LIMIT_CAP_S)) / 30n;
}

/** The static bounds of SPEC 3.4 and, with old = [midOld, wOld, elapsed], the rate limit. A first post passes null. */
export function postCurveCheck(
  mid: bigint[],
  w: bigint[],
  wMax: bigint,
  old: [bigint[], bigint[], bigint] | null,
  rateLimitPpm: bigint,
): "ok" | Refusal {
  if (mid.some((m, j) => j < 63 && m < mid[j + 1])) return "MidNotMonotone";
  if (mid.some((m, j) => m + w[j] > PPM)) return "RowOverOne";
  if (w.some((x) => x > wMax)) return "WOverMax";
  if (old !== null) {
    const [midOld, wOld, elapsed] = old;
    const allowed = rateLimitAllowed(rateLimitPpm, elapsed);
    const abs = (x: bigint) => (x < 0n ? -x : x);
    if (mid.some((m, j) => abs(m - midOld[j]) > allowed) || w.some((x, j) => abs(x - wOld[j]) > allowed)) {
      return "RateLimit";
    }
  }
  return "ok";
}

/** The 1% floor of SPEC 9, floored to the cent so the floor shown is the floor sent. */
export function minPayoutFloor(net: bigint, tolPpm: bigint): bigint {
  return (((net * (PPM - tolPpm)) / PPM) / 10_000n) * 10_000n;
}

// ---- keeper fold, SPEC 3.2 (floats, before the ppm rounding) ----
// Math.round rounds an exact .5 up and Python's round() rounds it to even; only an exact tie of p * 1e6 or
// w * 1e6 differs, which the vectors do not hit.

/** conf_frac floored at 5 bp, plus sigma_atm * sqrt(max_age_s / year). */
export function delta(confFrac: number, sigmaAtm: number, maxAgeS: number): number {
  return Math.max(5e-4, confFrac) + sigmaAtm * Math.sqrt(maxAgeS / 31536000);
}

export function midPpm(p: number): number {
  return Math.round(p * 1e6);
}

/** SPEC 3.2: lag is already at the devnet delta; the caller forms it as its reference does. */
export function keeperW(band: number, lag: number, mid: number, wMaxPpm: number): number {
  return Math.max(0, Math.min(wMaxPpm, 1e6 - mid, Math.round((band + lag) * 1e6)));
}
