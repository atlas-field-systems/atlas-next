mod predictor;
mod weights;

use std::cell::RefCell;

use predictor::Cache;
use weights::{VOCAB, WEIGHT_BYTES, WINDOW, Weights};

const CDF_LEN: usize = VOCAB + 1;

struct State {
    weights: Vec<u8>,
    cache: Cache,
    cdf: Box<[i32; CDF_LEN]>,
}

thread_local! {
    // Each codec has its own WebAssembly instance and memory.
    static STATE: RefCell<State> = RefCell::new(State {
        weights: vec![0; WEIGHT_BYTES],
        cache: Cache::new(),
        cdf: Box::new([0; CDF_LEN]),
    });
}

#[unsafe(no_mangle)]
extern "C" fn weights_ptr() -> *mut u8 {
    STATE.with_borrow_mut(|state| state.weights.as_mut_ptr())
}

#[unsafe(no_mangle)]
extern "C" fn weights_len() -> usize {
    WEIGHT_BYTES
}

#[unsafe(no_mangle)]
extern "C" fn window_size() -> usize {
    WINDOW
}

#[unsafe(no_mangle)]
extern "C" fn cdf_len() -> usize {
    CDF_LEN
}

#[unsafe(no_mangle)]
extern "C" fn forward(token: usize, pos: usize, needs_cdf: bool) -> *const i32 {
    STATE.with_borrow_mut(|state| {
        let weights = Weights::read(&state.weights);
        let x = predictor::forward(&weights, &mut state.cache, token, pos);
        if needs_cdf {
            predictor::distribution(&weights, &x, &mut state.cdf);
        }
        state.cdf.as_ptr()
    })
}
