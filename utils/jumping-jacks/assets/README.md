# Kora

Thrixel source `791c8ee2-f08f-4af9-8cd3-c58d70187efe`. The local GLB has a locally reshaped chest, waist, hips and thighs plus recentered limb pivots. Rigid node hierarchy, 1.72 m tall, Y up, facing +Z, soles at Y = 0. The default A pose appears in kora.jpg.

To reproduce poses.jpg, rotate these left groups around local Z from rest (degrees). Mirror the signs for Right. Apply the vertical offset once at the root.

| Node | Closed | Open |
| --- | ---: | ---: |
| Left_Shoulder_Ball_Group | -20 | 136 |
| Left_Elbow_Ball_Group | 0 | 50 |
| Left_Thigh_Group | -3 | 26 |
| Left_Foot_Group | 3 | -26 |
| Root Y offset (m) | -0.001 | -0.071 |

These are static pose references. The model contains no animation clips.

## Optional human demonstrator

Thrixel sculpt `33add34b-86f3-4973-9f0e-a29ad9da6ce6`, Mixamo rig `4d74afb7-485a-43c6-9538-b6fd03ea34a3`. The page loads `athlete.glb` on first selection. Its wide bind stance and tilted arms are accounted for in `human.js`, which uses the same cycle timing as Kora. Recheck the joint angles and sole height if replacing the mesh.
