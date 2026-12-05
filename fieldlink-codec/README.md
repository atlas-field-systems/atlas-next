Registration checks Command availability against its embedded Asset description. For a standalone availability report, pass the known Asset description as the second argument to `encode` or `decode` to check the subset. Availability decodes in Protocol Command order.

Run `npm run benchmark -w @atlas/fieldlink-codec` after `npm ci`. The benchmark counts 51-byte packets per record independently. Wire sizes include the selected overhead on every packet, including the last.

The fixture is a compressed JSON snapshot of the seeded #110 evaluation corpus (`bf9b3638`, `prototypes/fieldlink-codec-d312/realistic-corpus.ts`, `makeEvaluationCorpus()`). It includes the hand-written research examples used in codec tests and all generated records with a Fieldlink header. The original corpus predates standalone Command availability. Registration uses the description's Commands as its availability. IDs use first-seen counters per kind, thread IDs use maker A1, and Task queues omit the gateway-owned Asset ID.

Notes use the fixed Brown Corpus order-5 byte table when the complete frame is smaller. Headers 10, 11 and 12 identify a Task state report, Task or Observation with a note. After all structured fields, one bit selects the text tier (0 for static, 1 for neural). For static text the next six bits give the original byte count. Count 63 introduces a base-128 varint for the excess. Range-coded bytes follow, including the end-of-note symbol, with zero padding on the final frame byte. Each note starts with empty history. The decoder verifies the size choice and re-encodes the decoded bytes to verify the arithmetic stream.

Run `python3 fieldlink-codec/train-table.py` from the repository root to rebuild the bundled table. Pass `--archive path/to/brown.zip` to rebuild offline. The script checks SHA-256 for the archive, extracted text and final table before writing. The benchmark compares current sizes with the corresponding literal frame lengths from #147 (`ae876cf`). Corpus checks compare each decoded record with its input. The fixture `benchmark/literal-decoded-fields.json.gz` stores rounded Observation measurements and registrations whose available Commands came back in Protocol order. All other expected fields come directly from the input.

## Neural text profile

The exported `encode` and `decode` use the built-in static tier. From a project with the package installed, fetch the model into a local directory, then load that directory once per process.

```sh
uv run --script node_modules/@atlas/fieldlink-codec/fetch-model.py .atlas-model
```

```ts
import { loadNeuralCodec } from '@atlas/fieldlink-codec';

const codec = loadNeuralCodec('.atlas-model');
const frame = codec.encode(record);
const restored = codec.decode(frame);
```

For tests and benchmarks in the Atlas repository, run `uv run --script fieldlink-codec/fetch-model.py` from the repository root. Its default destination is `fieldlink-codec/.model`. It verifies the pinned SmolLM2-360M source files and the packed weights. Loading a missing or mismatched profile fails. A static-only receiver reports when a frame requires the model. Local neural tests skip when neither model file is installed. CI verifies the cached profile and requires those tests to run. Set `ATLAS_NEURAL_MODEL_DIR` to use another directory for tests and benchmarks.

The encoder tries neural text only when the smaller literal or static frame exceeds 74 bytes. The default work limit is 64 note tokens (D352). Pass a second argument such as `{ maxEncodeTokens: 32 }` to `loadNeuralCodec` to set a local limit. A zero limit skips neural encoding. The encoder stops tokenization at its work limit and sends the lower-tier frame for longer notes.

The fixed limit for a neural frame is 104 tokens (D359). The encoder clamps its work limit to 104. The decoder can accept a peer's limit up to 104 and rejects a larger count before running inference. The cap preserves the frozen 104-token context-boundary frame and will never increase.

The encoder keeps the lower tier on a tie. Note text follows the Protocol note rule (D353), so the tokenizer can represent every note and the encoder rejects any other text before choosing a tier. The integer predictor retains the inspection prompt and resets to it for every note and at the context boundary. Neural frames pack the token count into six bits, with 63 followed by Elias gamma of the excess plus one. The owner chose the bounded, trimmed arithmetic ending and the shared tier bit in D350. The arithmetic field drops its final run of equal bits when the run is at most 16 bits, then a one bit terminates the frame before byte padding. The decoder restores lookahead, mirrors the encoder using the same probabilities, and verifies canonical tokenization, arithmetic bits and tier choice.

On the 3,790-record fixture, 8 of 477 notes cross the 74-byte threshold. With the 64-token default, 7 use neural frames and the 76-token note keeps its 99-byte static frame. The largest frame drops from 115 to 99 bytes, or from four packets to three with 14 bytes of overhead per packet. With the limit raised to cover all eight notes, the largest frame is 74 bytes, or two packets at 14 bytes of overhead. Run `npm run benchmark -w @atlas/fieldlink-codec -- --all-tail-notes` to reproduce that result. Both runs print encode and decode time for each tail note.

The package ships the Rust predictor as `dist/inference.wasm`. Installing the package and running `npm run check` use the committed module. To rebuild it after editing the Rust source, run `sh fieldlink-codec/neural/rust/build-wasm.sh` from the repository root. Rustup selects the version pinned in the crate. CI runs the same command with `--check` to compare the rebuild byte for byte.
