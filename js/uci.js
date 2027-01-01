// Talks UCI to any Stockfish: a Web Worker in the browser, a native process in the cloud job.
export class Uci {
  constructor(post) { this.post = post; this.job = null; this.waiters = []; this.chain = Promise.resolve(); }
  feed(line) {
    for (const w of [...this.waiters]) if (line.startsWith(w.token)) { this.waiters.splice(this.waiters.indexOf(w), 1); w.ok(); }
    const j = this.job; if (!j) return;
    if (line.startsWith('info ') && line.includes(' pv ') && !/ (lower|upper)bound /.test(line)) {
      const n = +(/ multipv (\d+)/.exec(line)?.[1] ?? 1), s = / score (cp|mate) (-?\d+)/.exec(line);
      if (!s) return;
      j.lines[n - 1] = { cp: s[1] === 'cp' ? +s[2] : null, mate: s[1] === 'mate' ? +s[2] : null,
        depth: +(/ depth (\d+)/.exec(line)?.[1] ?? 0), pv: line.split(' pv ')[1].trim().split(' ') };
      if (n === 1) j.onInfo?.(j.lines);
    } else if (line.startsWith('bestmove')) { this.job = null; j.ok(j.lines.filter(Boolean)); }
  }
  wait(cmd, token) { return new Promise(ok => { this.waiters.push({ token, ok }); this.post(cmd); }); }
  async init(options = {}) {
    await this.wait('uci', 'uciok');
    for (const [k, v] of Object.entries(options)) this.post(`setoption name ${k} value ${v}`);
    await this.wait('isready', 'readyok');
  }
  // Forget earlier positions, so the same game always gives the same numbers.
  reset() { return this.chain = this.chain.then(() => { this.post('ucinewgame'); return this.wait('isready', 'readyok'); }); }
  // Requests are queued: an engine only handles one search at a time.
  analyse(opts) { return this.chain = this.chain.then(() => this.#run(opts)); }
  #run({ fen, moves = [], nodes, multipv = 3, onInfo, cancelled }) {
    if (cancelled?.()) return [];
    return new Promise(ok => {
      this.job = { lines: [], ok, onInfo };
      this.post(`setoption name MultiPV value ${multipv}`);
      this.post(`position fen ${fen}${moves.length ? ' moves ' + moves.join(' ') : ''}`);
      this.post(`go nodes ${nodes}`);
    });
  }
  stop() { if (this.job) this.post('stop'); }
}
