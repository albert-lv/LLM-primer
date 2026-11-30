import { useMemo, useState } from 'react';
import './island.css';

type Lang = 'zh' | 'en';
type Zero = 'none' | 'zero1' | 'zero3';

const labels: Record<string, { zh: string; en: string }> = {
  title: { zh: '并行策略探索器：切分你的模型', en: 'Parallelism Explorer: partition your model' },
  model: { zh: '模型规模（十亿参数）', en: 'Model size (B params)' },
  gpus: { zh: 'GPU 数量', en: 'GPU count' },
  mem: { zh: '单卡显存（GB）', en: 'GPU memory (GB)' },
  dp: { zh: '数据并行 (DP)', en: 'Data parallel (DP)' },
  tp: { zh: '张量并行 (TP)', en: 'Tensor parallel (TP)' },
  pp: { zh: '流水线并行 (PP)', en: 'Pipeline parallel (PP)' },
  zero: { zh: 'ZeRO 分片', en: 'ZeRO sharding' },
  none: { zh: '关闭', en: 'Off' },
  zero1: { zh: 'ZeRO-1（切优化器状态）', en: 'ZeRO-1 (shard optimizer)' },
  zero3: { zh: 'ZeRO-3/FSDP（全切）', en: 'ZeRO-3/FSDP (shard all)' },
  usage: { zh: '每卡内存估算', en: 'Estimated memory per GPU' },
  weights: { zh: '模型状态（权重、梯度和优化器）', en: 'Model state (weights, gradients, optimizer)' },
  act: { zh: '每 token 激活估算', en: 'Activation estimate per token' },
  free: { zh: '剩余', en: 'Free' },
  over: { zh: '⚠️ 超出显存！提高并行度或开 ZeRO。', en: '⚠️ Over GPU memory! Raise parallelism or enable ZeRO.' },
  ok: { zh: '粗估未超出显存；实际峰值仍需实测。', en: 'The rough estimate fits; measure actual peak memory.' },
  hint: { zh: '假设混合精度 AdamW、TP/PP 均匀切分且不卸载。激活仅为每 token 粗估，不含序列长度、微批量和临时缓冲，不能代表训练峰值。', en: 'Assumes mixed-precision AdamW, even TP/PP splits, and no offload. Activations are a per-token heuristic; sequence length, microbatch size, and temporary buffers are not included. This is not a peak-memory estimate.' },
  tip: { zh: '提示：TP 越大通信越密（每层两次 all-reduce），一般绑在 NVLink 域内；PP 增加流水线气泡；DP+ZeRO 是扩容最廉价的轴。', en: 'Tip: larger TP means denser communication (2 all-reduces per layer), keep it inside the NVLink domain; PP adds pipeline bubbles; DP+ZeRO is the cheapest axis to scale.' },
};

const MODEL_PRESETS = [1, 7, 13, 70, 175, 405, 671];

function estimateMemory(modelB: number, dp: number, tp: number, pp: number, zero: Zero) {
  // Mixed-precision AdamW: 2B weights, 2B gradients, 4B master weights, 8B moments.
  // ZeRO shards across DP ranks; TP and PP have already split the model.
  const bytesPerParam = zero === 'zero3' ? 16 / dp : zero === 'zero1' ? 4 + 12 / dp : 16;
  const stateGb = (modelB / (tp * pp)) * bytesPerParam;
  const hidden = Math.max(2048, Math.round(1024 * Math.pow(modelB, 1 / 3)));
  const layers = Math.max(12, Math.round(modelB / 2));
  const actGb = (34 * hidden * layers) / (tp * pp * 1e9);
  return { world: dp * tp * pp, stateGb, actGb, used: stateGb + actGb };
}

export default function ParallelismPlanner({ lang = 'zh' }: { lang?: Lang }) {
  const t = (k: keyof typeof labels) => labels[k][lang];
  const [modelB, setModelB] = useState(70);
  const [gpus, setGpus] = useState(64);
  const [mem, setMem] = useState(80);
  const [dp, setDp] = useState(8);
  const [tp, setTp] = useState(4);
  const [pp, setPp] = useState(1);
  const [zero, setZero] = useState<Zero>('zero1');

  const calc = useMemo(() => estimateMemory(modelB, dp, tp, pp, zero), [modelB, dp, tp, pp, zero]);
  const fits = calc.used <= mem;

  const suggest = () => {
    // simple heuristic: put TP=8 inside node, PP to fit, DP rest
    const nodeTp = Math.min(8, gpus);
    let best: { dp: number; tp: number; pp: number; zero: Zero } = { dp: 1, tp: nodeTp, pp: 1, zero: 'zero1' };
    let bestScore = Infinity;
    for (const z of ['none', 'zero1', 'zero3'] as const) {
      for (let tpC = 1; tpC <= 8; tpC *= 2) {
        for (let ppC = 1; ppC <= 32; ppC *= 2) {
          const dpC = Math.max(1, Math.floor(gpus / (tpC * ppC)));
          const { world, used } = estimateMemory(modelB, dpC, tpC, ppC, z);
          if (world > gpus) continue;
          const score = (used <= mem ? used / mem : 100 + used / mem) + (world < gpus ? 0.5 : 0) + (tpC > 4 ? 0.05 * tpC : 0);
          if (score < bestScore) { bestScore = score; best = { dp: dpC, tp: tpC, pp: ppC, zero: z }; }
        }
      }
    }
    setDp(best.dp); setTp(best.tp); setPp(best.pp); setZero(best.zero);
  };

  const bar = (v: number) => `${Math.min(100, (v / mem) * 100)}%`;

  return (
    <section className="island-card" aria-label={t('title')}>
      <p className="control-label">{t('title')}</p>
      <div className="controls-grid">
        <label>
          {t('model')} <strong>{modelB}B</strong>
          <input type="range" min="1" max="671" step="1" value={modelB} onChange={(e) => setModelB(Number(e.target.value))} />
        </label>
        <label>
          {t('gpus')} <strong>{gpus}</strong>
          <input type="range" min="1" max="2048" step="1" value={gpus} onChange={(e) => setGpus(Number(e.target.value))} />
        </label>
        <label>
          {t('mem')} <strong>{mem}GB</strong>
          <input type="range" min="16" max="192" step="4" value={mem} onChange={(e) => setMem(Number(e.target.value))} />
        </label>
      </div>
      <div className="island-actions">
        <button type="button" className="demo-button" onClick={suggest}>{lang === 'zh' ? '自动推荐配置' : 'Suggest config'}</button>
      </div>
      <div className="controls-grid">
        <label>{t('dp')} <strong>{dp}</strong><input type="range" min="1" max="1024" step="1" value={dp} onChange={(e) => setDp(Number(e.target.value))} /></label>
        <label>{t('tp')} <strong>{tp}</strong><input type="range" min="1" max="8" step="1" value={tp} onChange={(e) => setTp(Number(e.target.value))} /></label>
        <label>{t('pp')} <strong>{pp}</strong><input type="range" min="1" max="64" step="1" value={pp} onChange={(e) => setPp(Number(e.target.value))} /></label>
        <label>
          {t('zero')}
          <select value={zero} onChange={(e) => setZero(e.target.value as Zero)} style={{ padding: '0.4rem', borderRadius: '0.5rem', background: 'var(--sl-color-bg)', color: 'var(--sl-color-white)', border: '1px solid var(--sl-color-gray-5)' }}>
            <option value="none">{t('none')}</option>
            <option value="zero1">{t('zero1')}</option>
            <option value="zero3">{t('zero3')}</option>
          </select>
        </label>
      </div>

      <div className="metrics">
        <span className="token-pill">{lang === 'zh' ? '集群规模' : 'World size'}: <strong>{calc.world}</strong> GPU</span>
        <span className="token-pill">{t('weights')}: <strong>{calc.stateGb.toFixed(1)} GB</strong></span>
        <span className="token-pill">{t('act')}: <strong>{calc.actGb.toFixed(1)} GB</strong></span>
        <span className="token-pill">{t('usage')}: <strong>{calc.used.toFixed(1)} / {mem} GB</strong></span>
      </div>
      <div className="bars">
        <div className="bar-row">
          <span>{t('weights')}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: bar(calc.stateGb), background: 'var(--sl-color-accent-high)' }} /></div>
          <span>{calc.stateGb.toFixed(1)}</span>
        </div>
        <div className="bar-row">
          <span>{t('act')}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: bar(calc.actGb), background: 'var(--sl-color-accent)' }} /></div>
          <span>{calc.actGb.toFixed(1)}</span>
        </div>
        <div className="bar-row">
          <span>{t('free')}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: bar(Math.max(0, mem - calc.used)), background: 'var(--sl-color-gray-5)' }} /></div>
          <span>{Math.max(0, mem - calc.used).toFixed(1)}</span>
        </div>
      </div>
      <p className="hint" style={{ marginTop: '0.5rem' }}>{fits ? t('ok') : t('over')}</p>
      <p className="hint">{t('tip')}</p>
      <p className="hint">{t('hint')}</p>
    </section>
  );
}
