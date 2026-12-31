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
