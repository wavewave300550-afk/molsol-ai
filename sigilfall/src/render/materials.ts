/**
 * Stylised PBR "painted collectible miniature" materials.
 *
 * One MeshStandardMaterial per model covers every surface type: the paint job lives in
 * vertex colours, and a packed per-vertex `surf` attribute (Uint8 RGBA, normalised) holds
 *   x = roughness, y = metalness, z = emissive strength, w = surface class
 *   (class: 0 generic, 1 skin, 2 hair, 3 cloth, 4 gem; 255 = attribute missing → matte paint).
 * On top of PBR lighting the shader adds:
 *   - wrapped diffuse with a soft anime terminator band, warm subsurface tint on skin;
 *   - an anime "angel ring" sheen on hair;
 *   - a stylised studio reflection when the scene has no environment map (so metal still reads);
 *   - a painted rim light, and the hit-flash uniforms the battle code drives;
 *   - HDR emissive (vertex colour × uGlow) so runes and eyes feed the bloom pass.
 * Each model gets its own instances (cheap: they share GPU programs) so it can flash on hit.
 */
import * as THREE from 'three';

export interface MiniMaterialUniforms {
  uFlash: { value: THREE.Color };
  uFlashAmt: { value: number };
  uRim: { value: THREE.Color };
  uRimStr: { value: number };
  /** HDR multiplier for emissive surfaces (vertex colour × surf.z × uGlow) */
  uGlow: { value: number };
  /** strength of the cel terminator band (0 = soft PBR, 1 = hard anime) */
  uCel: { value: number };
  /** hair angel-ring sheen strength */
  uSheen: { value: number };
  /** stylised reflection strength used when the scene has no environment map */
  uEnvFallback: { value: number };
  /** seconds (ghost shimmer) */
  uTime: { value: number };
}

export type MiniMaterial = THREE.MeshStandardMaterial & { userData: { u: MiniMaterialUniforms } };

/** Surface classes stored in surf.w */
export const SURF_CLASS = { generic: 0, skin: 1, hair: 2, cloth: 3, gem: 4 } as const;

const FRAG_PARS = /* glsl */ `
uniform vec3 uFlash; uniform float uFlashAmt; uniform vec3 uRim; uniform float uRimStr;
uniform float uGlow; uniform float uCel; uniform float uSheen; uniform float uEnvFallback; uniform float uTime;
varying vec4 vSurf;
float gSkin = 0.0;
float gHair = 0.0;
float gCloth = 0.0;
float gCel = 0.3;
vec3 miniStudioEnv( vec3 r, float rough ) {
  // soft studio: warm ground, bright horizon band, cool sky, a key "softbox" up-left
  float y = r.y;
  vec3 ground = vec3( 0.26, 0.22, 0.2 );
  vec3 sky = vec3( 0.62, 0.7, 0.86 );
  vec3 col = mix( ground, sky, smoothstep( -0.45, 0.4, y ) );
  col += vec3( 1.1, 1.0, 0.9 ) * smoothstep( 0.1, 0.0, abs( y - 0.06 ) ) * ( 1.0 - rough );
  float box = smoothstep( 0.82, 0.96, dot( r, normalize( vec3( -0.45, 0.65, 0.6 ) ) ) );
  col += vec3( 2.4, 2.2, 1.9 ) * box * ( 1.0 - rough * 0.8 );
  return mix( col, vec3( 0.42, 0.42, 0.45 ), rough * rough * 0.7 );
}
`;

function patchPhysicalLights(src: string): string {
  return src
    .replace(
      'vec3 irradiance = dotNL * directLight.color;',
      `vec3 irradiance = dotNL * directLight.color;
	float nlRaw = dot( geometryNormal, directLight.direction );
	float wrapK = 0.16 + 0.34 * gSkin + 0.1 * gCloth + 0.12 * gHair;
	float soft = saturate( ( nlRaw + wrapK ) / ( 1.0 + wrapK ) );
	float cel = smoothstep( -0.04, 0.16, nlRaw + wrapK * 0.35 );
	float diffK = mix( soft, cel * 0.78 + soft * 0.22, gCel );
	vec3 irradianceD = diffK * directLight.color;
	float term = smoothstep( -0.4, 0.04, nlRaw ) * ( 1.0 - smoothstep( 0.04, 0.55, nlRaw ) );
	irradianceD += gSkin * term * vec3( 0.42, 0.1, 0.05 ) * directLight.color;`,
    )
    .replace(
      'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      'reflectedLight.directDiffuse += irradianceD * BRDF_Lambert( material.diffuseColor );',
    );
}

/** Painted PBR miniature material with rim light + hit flash uniforms. */
export function miniMaterial(opts: {
  rim?: number;
  rimStr?: number;
  transparent?: boolean;
  opacity?: number;
  ghost?: boolean;
  glow?: number;
  cel?: number;
  side?: THREE.Side;
} = {}): MiniMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
    metalness: 0,
    transparent: !!opts.transparent || !!opts.ghost,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  });
  const u: MiniMaterialUniforms = {
    uFlash: { value: new THREE.Color(1, 1, 1) },
    uFlashAmt: { value: 0 },
    uRim: { value: new THREE.Color(opts.rim ?? 0xfff1d6) },
    uRimStr: { value: opts.rimStr ?? 0.32 },
    uGlow: { value: opts.glow ?? 1 },
    uCel: { value: opts.cel ?? 0.32 },
    uSheen: { value: 0.55 },
    uEnvFallback: { value: 1 },
    uTime: { value: 0 },
  };
  m.userData.u = u;
  const ghost = !!opts.ghost;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying vec4 vSurf;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n\tvSurf = surf;');
    let fs = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS + (ghost ? '#define MINI_GHOST\n' : ''))
      .replace('#include <lights_physical_pars_fragment>', patchPhysicalLights(THREE.ShaderChunk.lights_physical_pars_fragment))
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
	vec4 sf = vSurf;
	if ( sf.w > 0.995 ) sf = vec4( 0.78, 0.0, 0.0, 0.0 );
	float sCls = floor( sf.w * 255.0 + 0.5 );
	gSkin = 1.0 - step( 0.5, abs( sCls - 1.0 ) );
	gHair = 1.0 - step( 0.5, abs( sCls - 2.0 ) );
	gCloth = 1.0 - step( 0.5, abs( sCls - 3.0 ) );
	float sGem = 1.0 - step( 0.5, abs( sCls - 4.0 ) );
	gCel = uCel;
	vec3 miniEmissive = diffuseColor.rgb * sf.z * uGlow;
	diffuseColor.rgb *= 1.0 - 0.72 * sf.z;`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max( sf.x, 0.04 );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sf.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += miniEmissive;')
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
	#ifndef USE_ENVMAP
	{
		vec3 miniR = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
		radiance += miniStudioEnv( miniR, material.roughness ) * uEnvFallback;
		iblIrradiance += mix( vec3( 0.22, 0.2, 0.2 ), vec3( 0.55, 0.6, 0.7 ), inverseTransformDirection( geometryNormal, viewMatrix ).y * 0.5 + 0.5 ) * uEnvFallback * 0.35;
	}
	#else
	{
		// painted-metal look (like a miniature painter's NMM highlights): blend the studio
		// reflection into metals so blades and plates always read bright, whatever the scene
		vec3 miniR = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
		radiance = mix( radiance, miniStudioEnv( miniR, material.roughness ), 0.5 * sf.y );
	}
	#endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
		vec3 miniN = normalize( normal );
		vec3 miniV = normalize( vViewPosition );
		float ndv = saturate( dot( miniN, miniV ) );
		float rimF = pow( 1.0 - ndv, 3.0 );
		outgoingLight += uRim * rimF * uRimStr * ( 1.0 - 0.5 * sf.y );
		// anime hair "angel ring": a broken specular band across the upper hair
		float ring = exp( - pow( ( miniN.y - 0.46 ) * 6.5, 2.0 ) ) * smoothstep( 0.0, 0.45, miniN.z );
		float jag = 0.5 + 0.5 * sin( vViewPosition.x * 150.0 + miniN.x * 11.0 );
		outgoingLight += gHair * ring * smoothstep( 0.2, 0.8, jag ) * uSheen * ( material.diffuseColor * 0.9 + 0.12 );
		// gems: a little internal sparkle
		outgoingLight += sGem * pow( ndv, 6.0 ) * diffuseColor.rgb * 0.6;
		#ifdef MINI_GHOST
		float shimmer = 0.82 + 0.18 * sin( uTime * 3.1 + vViewPosition.y * 14.0 + vViewPosition.x * 6.0 );
		diffuseColor.a *= ( 0.42 + 0.58 * rimF ) * shimmer;
		outgoingLight += uRim * rimF * 0.8;
		#endif
		outgoingLight = mix( outgoingLight, uFlash, uFlashAmt );
	}
	#include <opaque_fragment>`,
      );
    shader.fragmentShader = fs;
    fs = '';
  };
  m.customProgramCacheKey = () => (ghost ? 'mini-pbr-ghost-v4' : 'mini-pbr-v4');
  return m as MiniMaterial;
}

/** Unlit emissive paint (eyes, runes, crystals). `boost` > 1 makes it HDR so bloom picks it up. */
export function glowMaterial(additive = false, boost = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    vertexColors: true,
    color: new THREE.Color(boost, boost, boost),
    toneMapped: false,
    transparent: additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: !additive,
  });
}

/** Shared soft radial texture for particles and glows. */
let glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** Soft blob shadow texture used under miniatures and props. */
let blobTex: THREE.Texture | null = null;
export function blobTexture(): THREE.Texture {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(0.7, 'rgba(0,0,0,0.25)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}
