import * as THREE from 'three';

/** Team colours: saturated and cool-leaning so they pop against the orange lava. Index 0 = player by default. */
export const TEAM_COLORS: readonly THREE.Color[] = [
  '#36e2ff', // cyan (player)
  '#ff3df2', // magenta
  '#9dff3a', // lime
  '#b46bff', // violet
  '#ffe14a', // gold
  '#3a7dff', // azure
  '#ff6b9a', // rose
  '#2dffb3', // mint
  '#f2f2ff', // white
  '#ff9b2f', // amber
  '#7af0ff', // ice
  '#d0ff6b', // chartreuse
].map((h) => new THREE.Color(h));

export const teamColor = (i: number): THREE.Color => TEAM_COLORS[i % TEAM_COLORS.length]!;
export const teamHex = (i: number): string => '#' + teamColor(i).getHexString();
