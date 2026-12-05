pub const WIDTH: usize = 960;
pub const HIDDEN: usize = 2560;
pub const HEADS: usize = 15;
pub const HEAD_WIDTH: usize = 64;
pub const KV_HEADS: usize = 5;
pub const KV_WIDTH: usize = KV_HEADS * HEAD_WIDTH;
pub const VOCAB: usize = 49152;
pub const WINDOW: usize = 128;
pub const LAYERS: usize = 32;

const HEADER_BYTES: usize = 10 * 4;
const ROTARY_WORDS: usize = WINDOW * HEAD_WIDTH / 2;
const EXP_WORDS: usize = 5121;
const fn matrix_bytes(rows: usize, columns: usize) -> usize {
    rows * (4 + columns)
}
const LAYER_BYTES: usize = 2 * WIDTH * 4
    + 2 * matrix_bytes(WIDTH, WIDTH)
    + 2 * matrix_bytes(KV_WIDTH, WIDTH)
    + 2 * matrix_bytes(HIDDEN, WIDTH)
    + matrix_bytes(WIDTH, HIDDEN);
pub const WEIGHT_BYTES: usize = HEADER_BYTES
    + (2 * ROTARY_WORDS + EXP_WORDS + WIDTH) * 4
    + matrix_bytes(VOCAB, WIDTH)
    + LAYERS * LAYER_BYTES;

// The host verifies the frozen file hash before forwarding any tokens.
#[derive(Clone, Copy)]
pub struct Words<'a>(&'a [u8]);

impl Words<'_> {
    #[inline]
    pub fn get(self, index: usize) -> i32 {
        let start = index * 4;
        i32::from_le_bytes(self.0[start..start + 4].try_into().unwrap())
    }
}

pub struct Matrix<'a> {
    pub scales: Words<'a>,
    pub rows: &'a [u8],
    pub columns: usize,
}

impl Matrix<'_> {
    pub fn row(&self, index: usize) -> &[u8] {
        let start = index * self.columns;
        &self.rows[start..start + self.columns]
    }
}

pub struct Layer<'a> {
    pub norm: Words<'a>,
    pub query: Matrix<'a>,
    pub key: Matrix<'a>,
    pub value: Matrix<'a>,
    pub output: Matrix<'a>,
    pub ff_norm: Words<'a>,
    pub gate: Matrix<'a>,
    pub up: Matrix<'a>,
    pub down: Matrix<'a>,
}

pub struct Weights<'a> {
    pub cosine: Words<'a>,
    pub sine: Words<'a>,
    pub exp: Words<'a>,
    pub embedding: Matrix<'a>,
    pub final_norm: Words<'a>,
    layers: &'a [u8],
}

struct Cursor<'a>(&'a [u8]);

impl<'a> Cursor<'a> {
    fn take(&mut self, len: usize) -> &'a [u8] {
        let (head, tail) = self.0.split_at(len);
        self.0 = tail;
        head
    }

    fn words(&mut self, count: usize) -> Words<'a> {
        Words(self.take(count * 4))
    }

    fn matrix(&mut self, rows: usize, columns: usize) -> Matrix<'a> {
        Matrix {
            scales: self.words(rows),
            rows: self.take(rows * columns),
            columns,
        }
    }
}

impl<'a> Weights<'a> {
    pub fn read(bytes: &'a [u8]) -> Self {
        let mut cursor = Cursor(&bytes[HEADER_BYTES..]);
        Self {
            cosine: cursor.words(ROTARY_WORDS),
            sine: cursor.words(ROTARY_WORDS),
            exp: cursor.words(EXP_WORDS),
            embedding: cursor.matrix(VOCAB, WIDTH),
            final_norm: cursor.words(WIDTH),
            layers: cursor.take(LAYERS * LAYER_BYTES),
        }
    }

    pub fn layers(&self) -> impl Iterator<Item = Layer<'a>> {
        self.layers
            .as_chunks::<LAYER_BYTES>()
            .0
            .iter()
            .map(|bytes| {
                let mut cursor = Cursor(bytes);
                Layer {
                    norm: cursor.words(WIDTH),
                    query: cursor.matrix(WIDTH, WIDTH),
                    key: cursor.matrix(KV_WIDTH, WIDTH),
                    value: cursor.matrix(KV_WIDTH, WIDTH),
                    output: cursor.matrix(WIDTH, WIDTH),
                    ff_norm: cursor.words(WIDTH),
                    gate: cursor.matrix(HIDDEN, WIDTH),
                    up: cursor.matrix(HIDDEN, WIDTH),
                    down: cursor.matrix(WIDTH, HIDDEN),
                }
            })
    }
}
