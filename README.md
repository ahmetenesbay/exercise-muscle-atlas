# Exercise Muscle Atlas

A 3D anatomy model for the browser that also performs gym exercises. Click a muscle to see which exercises train it, or play an exercise and watch which muscles light up.

The activation numbers come from published EMG studies, and each one links to its paper. Where I found no usable measurement, the app says so and shows no number.

**[Open the live version](https://ahmetenesbay.github.io/exercise-muscle-atlas/)**

![Barbell back squat at the bottom position, with the activation panel open](docs/images/squat.jpg)

This is the first version (0.1.0) and the project is under active development.

## What it does

- **131 muscles**, each selectable on the model or through search by English, Latin or Turkish name.
- **141 exercises** with looping animations, including the barbells, dumbbells, cables, benches and machines they need.
- **Rankings per muscle.** Selecting a muscle lists its exercises, highest measured activation first.
- **Activation shown over the rep.** Working muscles brighten and dim as the load changes through the movement.
- **Deep muscles.** You can make the muscles covering a working deep muscle translucent.

| Selecting a muscle | Playing an exercise |
|---|---|
| ![Gluteus maximus selected, with its exercises ranked](docs/images/gluteus-maximus.jpg) | ![Lat pulldown on a cable machine](docs/images/lat-pulldown.jpg) |

## Where the numbers come from

Values are in **%MVIC**: muscle activity during the exercise as a percentage of the activity in a maximal voluntary isometric contraction.

| | |
|---|---|
| Exercises in the catalogue | 141 |
| With at least one published EMG value | 103 |
| Without a usable measurement | 38 |
| Individual muscle values | 424 |

![Dumbbell bench press: measured muscles with percentages, unmeasured ones listed separately, and the source below](docs/images/dumbbell-bench-press.jpg)

- Values are taken from research papers, mostly on PubMed Central and PubMed. A few come from preprints or theses.
- `≈` marks an approximate value.
- "Not measured" lists the main muscles of an exercise that its source did not record. They still light up to show when they work, but get no percentage.
- Each entry in [`src/data/exercises.json`](src/data/exercises.json) stores the citation, the link and a note on what was measured.

**Read the rankings as a guide.** Studies differ in load, participants, electrode placement and normalisation, so 70% in one paper and 65% in another may not be a real difference. EMG amplitude also doesn't directly measure muscle force or predict growth.

The brightness *during* a rep is this project's own estimate. It scales the published value by a simple load curve and is not a recorded EMG trace.

## Running it

You need a recent version of Node.js.

```sh
git clone https://github.com/ahmetenesbay/exercise-muscle-atlas.git
cd exercise-muscle-atlas
npm install
npm run dev
```

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Full test suite; takes several minutes |
| `npx vitest run src/tests` | App tests only |

With the development server running, `/?qa=barbell_back_squat&t=0,0.5` renders an exercise from six angles at the chosen points in the rep. Add `&fit=body` to frame the body without the equipment.

### Linking to an exercise or a muscle

Add `?exercise=` or `?muscle=` with an id from [`src/data/`](src/data): [`?exercise=lat_pulldown`](https://ahmetenesbay.github.io/exercise-muscle-atlas/?exercise=lat_pulldown), [`?muscle=gluteus_maximus`](https://ahmetenesbay.github.io/exercise-muscle-atlas/?muscle=gluteus_maximus).

## Using it from an AI assistant

The repository includes an [MCP](https://modelcontextprotocol.io) server, so an assistant can look up the atlas and answer with the published values and their sources. It runs on your computer, works offline and only needs Node.js; there is nothing to install after cloning.

Claude Code:

```sh
claude mcp add muscle-atlas -- node /path/to/exercise-muscle-atlas/mcp/server.mjs
```

Other clients that run local MCP servers usually take this configuration:

```json
{
  "mcpServers": {
    "muscle-atlas": {
      "command": "node",
      "args": ["/path/to/exercise-muscle-atlas/mcp/server.mjs"]
    }
  }
}
```

| Tool | Answers |
|---|---|
| `exercises_for_muscle` | "Which bodyweight exercises work the lats?" |
| `exercise_details` | "What does a front squat train, and which study says so?" |
| `list_exercises` | "Which kettlebell exercises are there?" |
| `list_muscles` | "What is in the rotator cuff?" |

## How it works

The app is plain JavaScript with [three.js](https://threejs.org), built with Vite.

1. **Model.** `tools/build-model.mjs` converts the Z-Anatomy meshes, groups them into muscles, attaches them to a 21-joint skeleton and writes the files in `public/model/`.
2. **Movement.** The 141 exercises share 44 movement patterns, such as squat, hinge and row. A pattern defines key poses, equipment, camera and load curve, and each exercise adds its own settings such as grip and stance. Inverse kinematics keeps hands on bars and feet on the floor.
3. **Colour.** The published value sets a muscle's peak brightness, and the load curve sets its brightness at each moment.

The tests also scan every animation for limbs passing through the body, the equipment or the floor.

```
src/data/       exercises, sources and muscle descriptions
src/motion/     skeleton, poses, movement patterns, equipment
src/ui/         panels, search and playback controls
src/tests/      app and movement tests
mcp/            the MCP server for AI assistants
tools/          model build, collision scan and their tests
public/model/   the generated 3D model
```

### Rebuilding the model

The generated model is included, so you only need this to change the geometry. Put `MuscularSystem100.fbx` and `SkeletalSystem100.fbx` from [Z-Anatomy](https://github.com/LluisV/Z-Anatomy/tree/PC-Version/Resources/Models/FBX) in `data/za/`, then run:

```sh
npm run build:model
node tools/cover-table.mjs
node tools/envelope-table.mjs
```

## Known limitations

- 38 exercises have no EMG values yet.
- The skeleton is simplified. The shoulder blades don't move separately from the collarbones, and the lower back doesn't bend vertebra by vertebra.
- Muscles are deformed by skinning, not simulated as soft tissue. They can look pinched or stretched in extreme positions.
- The animations were checked against exercise references, not motion-captured.

A separate model with joint motion and muscle paths based on published biomechanics is in progress and is meant to replace the current deformation.

## Contributing

Corrections are welcome, especially to EMG values. Please open an issue with the exercise, the muscle and a link to the paper. For animation problems, a screenshot and the exercise name are enough.

## Licence and credits

Released under [CC BY-SA 4.0](LICENSE).

- The 3D model is adapted from [Z-Anatomy](https://www.z-anatomy.com) (CC BY-SA 4.0). The meshes were regrouped, simplified and rigged for animation.
- Z-Anatomy is derived from BodyParts3D, © The Database Center for Life Science (CC BY 4.0).
- EMG values belong to the studies cited with each exercise.

This project is for education and is not medical advice.
