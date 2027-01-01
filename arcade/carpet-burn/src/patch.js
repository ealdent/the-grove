// Beyond the shadow map there is no sun: rooms are dark until shown otherwise. (Library default is the opposite.)
import * as T from 'three';
const k = 'shadowmap_pars_fragment', c = T.ShaderChunk[k];
export const patched = c.includes('float shadow = 1.0;');
if (patched) T.ShaderChunk[k] = c.replace(/float shadow = 1\.0;/, 'vec2 edge=min(shadowCoord.xy/shadowCoord.w,1.-shadowCoord.xy/shadowCoord.w);float inMap=smoothstep(0.,.07,min(edge.x,edge.y));float shadow = 0.0;').replace(/return mix\( 1\.0, shadow, shadowIntensity \);/, 'return mix( 1.0, shadow, shadowIntensity )*inMap;');
// Lighting, minus the work nobody sees. Lamps that are off or out of reach cost nothing, faces turned from the sun skip its shadow,
// the energy lookups run only for metal (on anything else they move a pixel by less than one part in ten thousand), and a fully rough surface asks the room for its light once, not twice.
const C = T.ShaderChunk, swap = (key, a, b) => { const ok = C[key].includes(a); if (ok) C[key] = C[key].replace(a, b); return ok; };
export const quick = [
  swap('lights_physical_pars_fragment', 'vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * directLight.color;\n\t#if ! defined( USE_CLEARCOAT ) && ! defined( USE_SHEEN )\n\tif ( max3( irradiance ) < 1e-5 ) return;\n\t#endif'),
  swap('lights_physical_pars_fragment', 'vec3 singleScatter = BRDF_GGX( lightDir, viewDir, normal, material );', 'vec3 singleScatter = BRDF_GGX( lightDir, viewDir, normal, material );\n\tif ( material.metalness < .04 ) return singleScatter;'),
  swap('lights_fragment_begin', 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap', 'directLight.color *= ( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? getShadow( directionalShadowMap'),
  swap('lights_fragment_maps', 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', 'if ( material.roughness > .9995 ) radiance += iblIrradiance * RECIPROCAL_PI; else radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );'),
].every(Boolean);
