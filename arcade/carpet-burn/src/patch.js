// Beyond the shadow map there is no sun: rooms are dark until shown otherwise. (Library default is the opposite.)
import * as T from 'three';
const k = 'shadowmap_pars_fragment', c = T.ShaderChunk[k];
export const patched = c.includes('float shadow = 1.0;');
if (patched) T.ShaderChunk[k] = c.replace(/float shadow = 1\.0;/, 'vec2 edge=min(shadowCoord.xy/shadowCoord.w,1.-shadowCoord.xy/shadowCoord.w);float inMap=smoothstep(0.,.07,min(edge.x,edge.y));float shadow = 0.0;').replace(/return mix\( 1\.0, shadow, shadowIntensity \);/, 'return mix( 1.0, shadow, shadowIntensity )*inMap;');
