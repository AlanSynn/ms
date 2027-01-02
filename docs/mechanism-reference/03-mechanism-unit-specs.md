# 03 — Mechanism Unit Contracts

This document defines each mechanism as a portable unit: identifiers, symbols, parameters, physical parts, coordinates, spacer stacks, and validation rules.

## 3.1 Shared parameter snapping contract

Before a mechanism becomes user-visible, exported, or fabricated, normalize it through the physical kit contract:

```pseudo
ready = params
ready.physical_profile_key = "motioncraft-kit"
ready.grid_system_enabled = true unless explicitly false
ready.grid_cell_cm = 2.0 unless another pitch choice is selected
ready.hole_diameter_mm = 4.0
ready.board_rows = 15
ready.board_columns = 15
ready.fabrication_ready_preset_mode = ready.grid_system_enabled
ready = snap_physical_params(mechanism_type, ready)
```

Snapping by family:

| Mechanism | Snapped parameters |
|---|---|
| `four_bar` | `input_link`, `coupler_link`, `output_link` → a whole number of spaces between holes, `20` to `160` mm. The part is the smallest printed link with that many holes, and a spare hole stays behind the first pin. `ground_link` → two holes of the board. |
| `slider_crank` | `crank_length`, `rod_length` → nearest `{40,80,120,160}` mm. |
| `gear_train` | `gear1_teeth`, `gear2_teeth` → nearest `{8,24,40,56}`; radii aliases filled. |
| `gear_linkage` | gear train as above; drive/output endpoint gears must have attachment holes; `linkage_pin_radius` → shared fabricated attachment radius on both endpoint gears; `linkage_arm_length`, `output_arm_length` → nearest printed link; `output_phase` → whole teeth of the output gear. |
| `planetary_gear` | forced to `sun=g8/8T`, `planet=g24/24T`, `ring=ring-g8-g24`; `planet_count` fixed at `1` until the multi-planet carrier recipe exists; carrier length snapped; ring/sun/planet gear teeth stay coplanar. |
| `cam_follower` | keep the 15×15 pegboard as the only base; snap the axis, guide cartridge, and follower module to board holes; only the swappable cam disk/profile changes. |

### Foundry ↔ Design parametric editing contract

Mechanism Foundry and Mechanism Design edit the same `MechanismConfig` fields. A control may be visual, draggable, or a compact selector, but it must write the canonical field and then run the same fabrication snap used by previews, blueprints, and assembly.

| Mechanism | Editable in Foundry and Design | Snap / derived fields |
|---|---|---|
| `4bar` | input link, coupler link, output link, output hole, ground angle/position | each link is pinned in two of its holes, 1 to 8 spaces apart, so L4 also serves 3 spaces; A and D sit in holes of the board, with a kit in one row or column; the part sits at B, at C or in a hole of the coupler between them. |
| `gear` | drive gear size, output gear size and hole, zero or more idler gear sizes, ground angle/position | the output is a hole of the output gear, which has to be G3/G5/G7 to move a part because G1 has none; every gear snaps to G1/G3/G5/G7 (`8/24/40/56` teeth); centre distances, gear ratio, and speed ratio derive from the ordered gear list. |
| `gear_linkage` | drive/output/idler gear sizes, one or more idler gears, output gear turned by a tooth, drive link and output link size, ground angle/position | drive and output gears must be G3/G5/G7 because G1 has no attachment holes; both crank pins snap to a shared real endpoint-gear attachment radius; each link snaps to L2/L4/L6/L8; the output gear only turns by whole teeth, because the idlers hold it. |
| `cam` | swappable cam profile samples, phase | visible cam edits update `camProfileSamples`; fabrication keeps the axle module, U-channel guide cartridge, and preassembled gravity follower module fixed while swapping only the cam disk. |
| `planetary_gear` | phase and driver grouping only until alternate ring/carrier recipes exist | physical recipe remains fixed to R56 + G1 + G3 + L2 so the assembly stack stays buildable. |

Parametric edits are portable only if the changed parts appear in `mechanismParts` (`utils/mechanismParts.ts`), which the 3D view, the lists, the steps, Blueprint, and Assembly read. Do not add a UI-only field that bypasses it.

## 3.2 Four-bar linkage — `four_bar`

### Identity

| Field | Value |
|---|---|
| Canonical key | `four_bar` |
| Aliases | `fourbar`, `four_bar_linkage`, `4_bar_linkage` |
| Foundry-visible | yes |
| Transfer/export | yes |
| Fabrication recipe | `four-bar-basic` |
| Guide SVG | `fabrication/assembly/03-four-bar-basic.svg` |

### Symbols

```text
A = fixed input ground pivot  = E9
B = floating input/coupler joint = F7
C = floating coupler/output joint = J7
D = fixed output ground pivot = I9
L_g = ground link length AD
L_i = input crank length AB
L_c = coupler length BC
L_o = output rocker length CD
E = hole of the coupler that holds the part, when it sits between B and C: `couplerPointDist` from B, with `couplerPointAngle` 0
θ = input angle of AB
φ = output angle of CD
```

### Current default Foundry parameters

| Param | Label | Default at p=20mm | Physical snap |
|---|---|---:|---|
| `ground_link` | Ground Link | `80 mm` | two holes of the board |
| `input_link` | Input Link | `20 mm` | two holes of a printed link, 1 to 8 spaces apart |
| `coupler_link` | Coupler Link | `80 mm` | two holes of a printed link, 1 to 8 spaces apart |
| `output_link` | Output Link | `40 mm` | two holes of a printed link, 1 to 8 spaces apart |
| `input_angle` | Input Angle | `30°` | angle, not a fabricated part |

The input link was 40 mm up to 0.0.24. That four-bar lined up twice in each turn, where it can flip or stick. The recipe and
the guide SVG below still show it; the parts are the same, and the app writes its steps for the sizes in use.

### Physical recipe parts

| Part | Count | Role |
|---|---:|---|
| `linkages:linkage-2-cell` (`L2`) | 2 | input crank and output rocker |
| `linkages:linkage-4-cell` (`L4`) | 1 | coupler |
| `spacers:s10` | 8 | clearance stacks |
| paper fasteners | per joint | pivots/joints |

### Geometry and topology

The current physical recipe is a crank-rocker-like four-bar with an implicit ground link:

```text
A(E9) -- L2/input -- B(F7) -- L4/coupler -- C(J7) -- L2/output -- D(I9)
D(I9) -- board/ground -- A(E9)
```

Board coordinate interpretation:

| Point | Coord | Role | Board-pinned? | Stack start |
|---|---|---|---:|---|
| `A` | `E9` | `board` | yes | `B@E9` |
| `B` | `F7` | `link_joint_reference` / `link_end_reference` | no | `J_link@F7` |
| `C` | `J7` | `link_joint_reference` / `link_end_reference` | no | `J_link@J7` |
| `D` | `I9` | `board` | yes | `B@I9` |

### Exact assembly steps and stacks

| Step | Action | Coords / roles | Stack |
|---:|---|---|---|
| 1 | Set ground pivots | `E9(board)`, `I9(board)` | `B@E9 > F > tabs-behind-board`, repeated at `I9` |
| 2 | Add input link | `E9(board)`, `F7(link_end_reference)` | `B@E9 > S10 > L2_input > fastener-head` |
| 3 | Add coupler | `F7(link_joint_reference)`, `J7(link_end_reference)` | `J_link@F7 > F > S10 > L4_coupler > S10 > tabs-loose` |
| 4 | Add output link | `J7(link_joint_reference)`, `I9(board)` | `B@I9 > S10 > L2_output > fastener-head` |
| 5 | Join output to coupler | `J7(link_joint_reference)` | `J_link@J7 > F > S10 > L4_coupler > S10 > tabs-loose` |

### Four-bar rules to preserve in another app

1. `F7` and `J7` are moving joint references; never draw/emit them as board pins.
2. Board only supplies the ground link `A-D` and the two fixed pivots `A`, `D`.
3. `S10` separates moving layers. Board-fixed single-link pivots `A` and `D` render as `fastener-end > S10 board-side spacer > linkage > fastener-head`; do not add a second outboard/top spacer there. Floating shared joints `B` and `C` keep the spacer between the two moving link layers. So input and output link lie side by side on the board, and the coupler lies on top of both. A pin at `E` goes through the coupler and the part, and nothing else.
4. The displayed valid input-angle range may be less than 360°. If the loop solver has no valid closure for an input angle, do not fake a complete revolution; display only the valid angle interval(s). An angle at which the input link touches the output link is not valid either, because both lie on the board (`utils/fabricationReadiness.ts`).
5. If a future editor lets users drag joints, the on-screen joint point and the stored parameter must update together: `|AB|`, `|BC|`, `|CD|`, `|AD|` must snap to the same physical length set when physical mode is enabled.
6. Do not require Grashof full rotation for a physical four-bar. Grashof decides full rotation, not whether the linkage can exist. Non-Grashof four-bars should still be allowed if they have a valid partial motion range.
7. Fit motion and Recommend offer less than what can exist: the input turns all the way round, coupler and output link never meet at less than 30°, and input and output link never touch (`utils/fourBarShapes.ts`).

## 3.3 Gear train — `gear_train`

### Identity

| Field | Value |
|---|---|
| Canonical key | `gear_train` |
| Aliases | `gear` |
| Foundry-visible | yes |
| Transfer/export | yes |
| Fabrication recipe | `gear-train-basic` |
| Guide SVG | `fabrication/assembly/01-gear-train-basic.svg` |

### Symbols

```text
G_a = drive gear
G_b = driven gear
T_a,T_b = tooth counts
r_a,r_b = pitch radii
ω_a,ω_b = angular velocities
τ_in = input torque display value
center_distance = r_a + r_b + g
gear_ratio = T_b / T_a
ω_b = -ω_a × T_a/T_b   # opposite direction for external gears
```

### Foundry defaults and snapping

| Param | Default | Snap |
|---|---:|---|
| `gear1_teeth` / drive size | `24` | one of `{8,24,40,56}` teeth |
| `gear2_teeth` / output size | `24` | one of `{8,24,40,56}` teeth |
| `idler_teeth[]` | `[]` | each idler one of `{8,24,40,56}` teeth; may be inserted between drive and output |
| `input_torque` | `200 Nm` | display/simulation only |
| `input_angle` | `30°` | angle only |

### Physical recipe parts

| Part | Count | Role |
|---|---:|---|
| `gears:g24` (`G3`) | 2 | drive and driven gears |
| `spacers:s10` | 8 | clearance stacks |

### Exact recipe

| Step | Coords / roles | Stack |
|---:|---|---|
| 1 | `F8(board)` | `B@F8 > F > tabs-behind-board` |
| 2 | `F8(board)` | `B@F8 > S10 > G3_drive > fastener-head` |
| 3 | `I8(board)` | `B@I8 > S10 > G3_driven > fastener-head` |
| 4 | `F8(board)`, `I8(board)` | mesh check: drive and output counter-rotate with teeth engaged |

Compatibility record:

```text
F8 ↔ I8 = 3 board cells = 60.0 mm
G3 + G3 pitch chain = 30.0 + 30.0 = 60.0 mm
error = 0.0 mm
tolerance = 3.6 mm for each adjacent meshing pair
```

Rules:

1. The two-gear crank places drive and output G3 gears on fixed board axles `F8` and `I8` in direct mesh; no idler is required.
2. Drive, idler, and driven gears in an external gear train are coplanar on fixed board axles when the pitch chain is complete. Lower z is the board side: each gear axle renders `board > S10 board-side spacer > gear > fastener-head`. `S10` spacers are local washers on each axle; they must not push meshing gear plates onto different z planes.
3. Each visible axle/fastener stack must pass through the gear centre and the adjacent board-side `S10` spacer; no gear may float beside or away from its centre shaft.
4. Adjacent gears should touch lightly; physical tolerance is loose educational tolerance, not precision gearbox backlash.
5. If an app chooses other gear pairs or inserts idlers via `gearTrainRadii`, verify each adjacent board distance equals `r_i+r_{i+1}+g` within tolerance.
6. If using a handle, attach to a real gear attachment hole; `G1` has no attachment holes.

## 3.4 Gear linkage crank — `gear_linkage`

### Identity

| Field | Value |
|---|---|
| Canonical key | `gear_linkage` |
| Aliases | `gear+linkage`, `gear_linkage_train` |
| Foundry-visible | yes |
| Transfer/export | yes |
| Fabrication recipe | `gear-linkage-crank` |
| Guide SVG | `fabrication/assembly/04-gear-linkage-crank.svg` |

### Symbols

```text
A = drive gear fixed board axle = E9
D = output gear fixed board axle = J9
B = off-centre crank pin on drive gear G_a, at F9
C = off-centre crank pin on output gear G_b, near K9
R = shared moving linkage/output connector reference, near H6
ρ = linkage_pin_radius = |A-B| = |D-C|
L = linkage_arm_length = |B-R|, and |C-R| unless output_arm_length says another length
θ = input gear angle
```

### Defaults and snapping

| Param | Default | Snap |
|---|---:|---|
| `gear1_teeth` / drive size | `24` | one of `{24,40,56}` teeth; `G1` rejected at endpoints because it has no attachment holes |
| `gear2_teeth` / output size | `24` | one of `{24,40,56}` teeth; same endpoint attachment rule |
| `idler_teeth[]` | `[8, 8]` | at least one; each one of `{8,24,40,56}` teeth; idlers change centre spacing and output parity but do not carry crank pins |
| `linkage_pin_radius` | `20 mm` | nearest shared fabricated attachment radius on both endpoint gears |
| `linkage_arm_length` | `80 mm` | nearest linkage length; the drive link, and the output link too unless it has a length of its own |
| `output_arm_length` | none | nearest linkage length, stored only when it differs from the drive link |
| `output_phase` | `0°` | whole teeth of the output gear, `360° / gear2_teeth` each |
| `gear_linkage_enabled` | `1.0` | flag |
| `input_angle` | `30°` | angle only |

### Physical recipe parts

| Part | Count | Role |
|---|---:|---|
| `gears:g24` (`G3`) | 2 | drive and output endpoint gears |
| `gears:g8` (`G1`) | 2 | gears between them |
| `linkages:linkage-4-cell` (`L4`) | 2 | paired crank linkage arms `B-R` and `C-R` |
| `spacers:s10` | 9 | clearance stacks |

### Exact recipe

| Step | Coords / roles | Stack |
|---:|---|---|
| 1 | `E9(board)` | `B@E9 > S10 > G3_drive > fastener-head` |
| 2 | `G9(board)`, `H9(board)` | `B@G9 > S10 > G1 > fastener-head`, repeated at `H9` |
| 3 | `J9(board)` | `B@J9 > S10 > G3_output > fastener-head` |
| 4 | `F9(gear_handle_reference)`, `H6(link_end_reference)` | `H_gear@F9 > gear-hole > F > S10 > L4_drive > tabs-loose` |
| 5 | `K9(gear_handle_reference)`, `H6(link_end_reference)` | `H_gear@K9 > gear-hole > F > S10 > S10 > S10 > L4_output > tabs-loose` |
| 6 | `H6(link_end_reference)` | `E_link@H6 > L4_drive > S10 > L4_output > F > tabs-loose` |

Compatibility:

```text
E9 ↔ G9 ↔ H9 ↔ J9 = 2 + 1 + 2 board cells = 100.0 mm
G3 + G1 + G1 + G3 pitch chain = 40.0 + 20.0 + 40.0 = 100.0 mm
B-R = C-R = selected fabricated linkage length
```

Rules:

1. B and C attach to off-centre gear handle holes, not to board axles.
2. Gear A and gear D do not touch. The idlers between them fill the pitch-chain distance, turn one with the other and do not carry crank links. Without an idler nothing turns gear D, so the mechanism is not ready to build; older files with two separate gears still open.
3. The drive/output/idler gears remain coplanar on their fixed board axles; each centre stack is `board > S10 > gear > fastener-head`.
4. The B crank stack passes through the real drive gear plate hole, then `S10`, then the lower drive linkage plane.
5. The C crank stack passes through the real output gear plate hole, then three `S10` spacers, then the upper output linkage plane. The one in the middle fills the layer of the drive link.
6. R is the only moving output connector; it stacks the two linkage ends with one S10 clearance spacer and a shared fastener, and it is not pinned to the board.
7. `linkage_pin_radius` must be a radius available on both selected endpoint gears.
8. Both link arms should be real linkage bar lengths, `L4` in the default recipe. They may differ.
9. Simulation succeeds only when R is the circle intersection of the two linkage lengths around B and C.
10. Another tooth or another hole of gear D makes another motion. A build step has to say how gear D stands when it goes on, and which of its holes takes the link (`endGearsStand` in `utils/fabricationRecipes.ts`).

## 3.5 Cam follower — `cam_follower`

### Identity

| Field | Value |
|---|---|
| Canonical key | `cam_follower` |
| Aliases | `cam`, `cam_profile` |
| Foundry-visible | yes |
| Transfer/export | yes |
| Fabrication recipe | `pegboard-gravity-cam-follower` |
| Guide SVG | `fabrication/assembly/02-cam-follower-basic.svg` |
| Final structure name | Pegboard-mounted gravity cam follower module |

### Module contract

15×15 pegboard remains the only standardized base and coordinate system. Do not generate a separate backplate for the cam. The cam recipe is a set of pegboard-mounted plug-in modules:

```text
15x15 pegboard
+ cam axle module
+ swappable cam disk
+ U-channel guide cartridge
+ preassembled gravity follower module
+ paper/wood washer and spacer modules
```

Fixed modules:

- 15×15 pegboard base: already present, not exported as a new part.
- Cam axle module: `axle peg + crank handle + paper washer + cam spacer + cam lock disk`.
- U-channel guide cartridge: one cartridge that integrates guide side rails, front cover, top stop, bottom stop, and peg connector tabs.
- Preassembled gravity follower module: square vertical rod, rounded follower head, weight block, and output tab.

Swappable module:

- Cam disk only. Initial classroom kit supports eccentric circle and oval; pear and custom drawn cams are valid follow-up disk profiles if the edge has no sharp drop.

Forbidden for this recipe:

- No rubber bands, springs, metal bearings, plastic spacers, or free-floating loose rail assembly.
- No new backplate.
- No old `S10`/round-follower/bracket stack for the default cam recipe.

### Symbols

```text
C = cam centre / axle peg at G10
G = vertical guide cartridge mounted above the cam
F = gravity follower module constrained to vertical translation
r(θ) = sampled cam disk radius at input angle θ
h(θ) = follower lift from cam contact
```

Simulator mapping:

```text
cam = rotating rigid body
follower = vertical prismatic body
guide = x-position and theta constraint
contact = cam boundary vs rounded/capsule follower head
gravity = downward preload
```

### Defaults and snapping

| Param | Default | Snap |
|---|---:|---|
| `cam_radius` | `15 mm` nominal profile radius | nearest swappable cam disk profile family |
| `camProfileSamples` | smooth one-lobe lift profile | sampled disk outline; no sharp drop |
| `follower_length` | module travel range, not a loose link | fixed by guide cartridge and preassembled follower module |
| `input_angle` | `30°` | angle only |
| board location | cam axle near `G10`, guide near `K10/I10` | 15×15 pegboard holes |

### Physical recipe parts

| Part | Count | Role |
|---|---:|---|
| `cam_modules:axle-peg` | 1 | rotating axle through the pegboard |
| `cam_modules:crank-handle` | 1 | hand crank behind the board |
| `cam_modules:cam-lock-disk` | 1 | friction-fit disk that keeps the cam on the axle |
| `cam_modules:paper-washer` | 3 | low-friction washer at crank/board, board/cam, and cam/lock faces |
| `cam_modules:cam-spacer` | 1 | spacing tube/ring that keeps the cam disk off the pegboard |
| `cam_modules:swappable-cam-disk` | 1 | replaceable cam profile disk |
| `cam_modules:u-channel-guide-cartridge` | 1 | integrated guide side rails, cover, stops, and peg tabs |
| `cam_modules:gravity-follower-module` | 1 | preassembled weighted vertical follower with rounded head and output tab |

### Exact recipe

| Step | Coords / roles | Stack |
|---:|---|---|
| 1 | `G10(board)` | `pegboard@G10 > crank handle behind board > axle peg > paper washer` |
| 2 | `G10(board)` | `paper washer > cam spacer > swappable cam disk > paper washer > cam lock disk` |
| 3 | `K10(board)`, `I10(board)` | `U-channel guide cartridge plugged into pegboard` |
| 4 | `I10(guide_reference)`, `G10(board)` | `preassembled gravity follower module inside guide; rounded head rests on cam disk` |
| 5 | `G10(board)`, `I10(guide_reference)` | `turn crank; cam edge lifts follower; follower returns by gravity` |

Rules:

1. The 15×15 pegboard is the coordinate frame and structural base; do not fabricate another backplate.
2. The axle peg must fit the board hole: loose enough to rotate, tight enough to avoid wobble.
3. The crank handle lives behind the board; the cam disk and follower contact live in front of the board.
4. Paper washers and the cam spacer prevent rubbing. They are local cam-module parts, not the generic S10 moving-stack contract.
5. The guide cartridge is one student-facing module. Its guide side rails, front cover, stops, and peg tabs are not separate loose classroom parts.
6. The follower is preassembled as a weighted gravity follower module. Students do not build the rod, head, weight block, and output tab separately.
7. The follower rod is modeled as square/anti-rotation in fabrication; the simulator may render its contact as a capsule follower head.
8. Only the cam disk is intended to be swapped often. Cam shape is the learning variable.
9. Cam profiles must be smooth enough that the follower stays in contact; no sharp edges or sudden vertical drops.
10. If the follower binds, the recovery path is cartridge alignment, washer/spacer clearance, or a smoother/smaller cam disk profile.

## 3.6 Planetary gear — `planetary_gear`

### Identity

| Field | Value |
|---|---|
| Canonical key | `planetary_gear` |
| Aliases | `planetary`, `planetary gear` |
| Foundry-visible | yes |
| Transfer/export | yes |
| Fabrication recipe | `planetary-gear-basic` |
| Guide SVG | `fabrication/assembly/05-planetary-gear-basic.svg` |

### Symbols

```text
S = sun gear = G1 / g8 / 8 teeth
P = planet gear = G3 / g24 / 24 teeth
R = fixed ring gear = R56 / ring-g8-g24
C = carrier link = L2
O = sun/ring centre = H8
P_c = planet axle on carrier near J8
r_s = 10 mm
r_p = 30 mm
r_ring_pitch = r_s + 2r_p = 70 mm
```

### Defaults and snapping

| Param | Default | Snap |
|---|---:|---|
| `sun_teeth` | `8` | forced to first gear preset `g8` |
| `planet_teeth` | `24` | forced to second gear preset `g24` |
| `planet_count` | `1` | fixed single-planet authoring recipe until multi-planet carrier fabrication is implemented |
| `carrier_arm_length` | `40 mm` | nearest linkage length, default `L2` |
| `physical_ring_gear` | `ring-g8-g24` | forced |
| `input_angle` | `30°` | angle only |

### Physical recipe parts

| Part | Count | Role |
|---|---:|---|
| `ring_gears:ring-g8-g24` (`R56`) | 1 | fixed internal ring |
| `gears:g8` (`G1`) | 1 | rotating sun gear |
| `gears:g24` (`G3`) | 1 | moving planet gear |
| `linkages:linkage-2-cell` (`L2`) | 1 | carrier arm |

### Planetary render / spacer plane contract

The default authoring type is the common sun–ring–planet gearset: fixed ring, sun input, carrier output. The [Benchtop Hybrid planetary gearset reference](http://www.benchtophybrid.com/PG_Types.html) shows the same basic family and notes that one displayed planet is enough for clarity while extra planets are optional for balance/torque. MotionCraft therefore keeps the current single-planet fabrication recipe until a multi-planet carrier part exists.

For every assembled preview and simulation:

- `R56`, `G1`, and `G3` render on one shared gear mesh plane so the internal ring, sun, and planet teeth can mesh physically.
- `L2 carrier linkage` renders on the next spacer plane and connects the sun center to the moving planet axle.
- The center pin stack is `G1 sun gear → S10 → L2 carrier linkage`; the planet pin stack is `L2 carrier linkage → S10 → G3 planet gear`.
- The ring mount holes are fixed board fasteners. They are not carrier pins and must not be counted as the moving sun/planet axle stack.
| `spacers:s10` | 8 | clearance stacks |

### Exact recipe

| Step | Coords / roles | Stack |
|---:|---|---|
| 1 | `H8(board)` | `B@H8 > F > tabs-behind-board` |
| 2 | `H4(board)`, `D8(board)`, `L8(board)`, `H12(board)` | `B@H4 > F > S10 > R56_fixed > tabs-behind-board`, repeated |
| 3 | `H8(board)` | `B@H8 > F > S10 > G1_sun > S10 > tabs-loose` |
| 4 | `H8(board)`, `J8(carrier_reference)` | `B@H8 > F > S10 > L2_carrier > S10 > tabs-loose` |
| 5 | `J8(carrier_reference)` | `H_carrier@J8 > F > S10 > G3_planet > S10 > tabs-loose` |
| 6 | `H8(board)`, `J8(carrier_reference)` | planet carrier stack for motion check |

Compatibility:

```text
H8 ↔ J8 = 2 board cells = 40.0 mm
G1 + G3 required external centre distance = 10 + 30 = 40.0 mm
ring internal pitch radius = 10 + 2 × 30 = 70.0 mm
```

Rules:

1. Ring is fixed to board at four mount holes.
2. Sun axle is board-fixed; sun gear rotates freely.
3. Carrier rotates around sun axle.
4. Planet axle is on the carrier, not the board. `J8` is a moving reference.
5. Planet gear must mesh with both sun and internal ring. Do not use arbitrary gear sizes unless a matching ring gear exists.
6. Current physical package includes only `ring-g8-g24`.

## 3.7 Slider crank — `slider_crank`

### Identity

| Field | Value |
|---|---|
| Canonical key | `slider_crank` |
| Aliases | `slider-crank`, `slidercrank` |
| Foundry-visible | no |
| Transfer/export | yes |
| Fabrication recipe | `slider-crank-basic` |
| Guide SVG | `fabrication/assembly/06-slider-crank-basic.svg` |

### Symbols

```text
A = fixed crank axle = E9
B = crank/rod moving joint = F7
C = slider block / rod end = L7
L_c = crank length = |AB|
L_r = rod length = |BC|
x = slider displacement along guide
θ = crank angle
```

### Defaults and snapping

| Param | Default | Snap |
|---|---:|---|
| `crank_length` | `40 mm` | nearest linkage length |
| `rod_length` | `120 mm` | nearest linkage length |
| `gas_pressure` | `500 kPa` | simulation/display only |
| `input_angle` | `30°` | angle only |

### Physical recipe parts

| Part | Count | Role |
|---|---:|---|
| `linkages:linkage-2-cell` (`L2`) | 1 | crank |
| `linkages:linkage-6-cell` (`L6`) | 1 | connecting rod |
| `brackets:3-hole-straight` | 1 | fixed straight guide |
| `brackets:2-hole-straight` | 1 | moving slider block |
| `spacers:s10` | 8 | clearance stacks |

### Exact recipe

| Step | Coords / roles | Stack |
|---:|---|---|
| 1 | `E9(board)` | `B@E9 > F > tabs-behind-board` |
| 2 | `E9(board)`, `F7(link_end_reference)` | `B@E9 > S10 > L2_crank > fastener-head` |
| 3 | `F7(link_joint_reference)`, `L7(slider_reference)` | `J_link@F7 > F > S10 > L6_rod > S10 > tabs-loose` |
| 4 | `K7(board)`, `L7(board)`, `M7(board)` | `B@K7 > F > S10 > bracket3_fixed_guide > tabs-behind-board`, repeated |
| 5 | `L7(slider_reference)` | `E_link@L7 > F > S10 > bracket2_slider > S10 > tabs-loose` |
| 6 | `E9(board)`, `L7(slider_reference)` | slider stack for motion check |

Rules:

1. `F7` is a moving crank/rod joint, not board-pinned.
2. `L7` is the slider block reference when used as `slider_reference`, not a board pin.
3. The guide bracket at `K7/L7/M7` is fixed; the slider block is moving.
4. Rod length should exceed crank length enough to avoid singular/over-centre binding in the intended range.

## 3.8 Computational/content-only linkages

The codebase has domain/content references for linkage families beyond the current physical recipe set.

### Three-bar / crank-rocker reference

| Field | Value |
|---|---|
| Content file | `source/mechanism-content/linkage_three_bar.json` |
| Physical recipe | none |
| Export contract | not in Foundry supported export set |
| Rule | Treat as educational/content unless a future recipe is defined. |

### Five-bar linkage

| Field | Value |
|---|---|
| Content file | `source/mechanism-content/linkage_five_bar.json` |
| Domain type | `LinkageType.FIVE_BAR` |
| Physical recipe | none |
| Export contract | not in Foundry supported export set |
| Key caution | Requires synchronized dual inputs; can enter singular positions quickly. |

Portable note: A five-bar physical implementation cannot be inferred by simply adding one more linkage to the four-bar recipe. It needs explicit dual-driver phase rules, stack rules, collision/singularity handling, and likely two fixed input pivots.

### Six-bar linkage

| Field | Value |
|---|---|
| Catalog key | `six_bar` in `source/mechanism-catalog.snapshot.json` |
| Content file | `source/mechanism-content/linkage_six_bar.json` |
| Domain type | `LinkageType.SIX_BAR` |
| Physical recipe | none |
| Export contract | not in Foundry supported export set |
| Key caution | Stephenson-style six-bar combines two four-bar loops; tolerance-sensitive. |

Current catalog parameters:

| Param | Default | Range |
|---|---:|---|
| `link1_length` | `40 mm` | `20..80 mm` |
| `link2_length` | `90 mm` | `40..140 mm` |
| `link3_length` | `70 mm` | `30..110 mm` |
| `speed` | `0.8x` | `0.1..3.0x` |

Portable note: Do not show six-bar as fabrication-ready until a stack/part/board recipe equivalent to the recipes above exists.

## 3.9 Catalog-only Geneva drive

| Field | Value |
|---|---|
| Catalog key | `geneva_drive` |
| Foundry-visible | no |
| Physical recipe | none |
| Export contract | no |
| Parameters | `num_slots`, `drive_radius`, `geneva_radius`, `speed` |

Treat Geneva drive as a non-portable legacy catalog idea unless the target app implements a new generator and physical recipe.

## 3.10 “All mechanisms” implementation priority

For another app that wants parity with the current production product, implement in this order:

1. `four_bar`
2. `gear_train`
3. `gear_linkage`
4. `cam_follower`
5. `planetary_gear`
6. `slider_crank`

Then optionally add:

7. `three_bar`, `five_bar`, `six_bar` as simulation-only linkages, clearly labelled non-fabrication-ready.
8. `geneva_drive` only after adding real implementation and fabrication data.

## 3.11 Driving metadata contract

Mechanisms connect back to one input driver through intermediate gear trains. The durable metadata contract (implemented in `types.ts` and `utils/kinematics.ts`):

- `gearTrainRadii`: ordered external spur gear pitch radii. Two values preserve the drive/output pair; more values are idlers between them. A gear linkage needs three or more. `gearTrainPitchRadii` in `utils/kinematics.ts` derives the effective radii, preferring the explicit list over preset lengths.
- `driverGroupId`: mechanisms sharing a group id are driven by the same virtual input shaft.
- `driverPhaseOffset`: per-mechanism phase relative to the group driver, shifting the mechanism's local input phase before the kinematic constraints are sampled.

Keep this as `driverGroupId` + `driverPhaseOffset` first; add a full constraint-graph solver only once multi-driver UI exists. Any number of external spur gears is allowed through `gearTrainRadii`.
