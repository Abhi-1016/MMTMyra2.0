// js/components/scoring-engine.js - Dynamic Group Consensus Scoring Engine (Replaces Hardcoded rawFactors)

import { appState } from '../state.js';
import { SCORING_FACTORS } from '../data.js';
import { computeDynamicDestinationScores } from '../agents/scoring.js';

export function renderScoringEngine(container) {
  const weights = appState.state.weights;
  const destinations = appState.state.trip.destinationOptions;
  const members = appState.state.members || [];

  const calculatedDestinations = computeDynamicDestinationScores({
    destinations,
    members,
    weights,
    memberDateSelections: appState.state.memberDateSelections || {},
    tripDurationDays: 4
  });

  container.innerHTML = `
    <div class="scoring-engine-panel">
      <div class="scoring-header">
        <div>
          <div class="section-kicker">Consensus Agent • Explainable Dynamic Scoring</div>
          <h2 class="panel-heading">Dynamic Group Consensus Scoring</h2>
          <p class="panel-subtext">
            Hard feasibility constraints gate eligibility first; soft preference scores are computed dynamically from member budgets, diets, pace, and calendar overlap.
          </p>
        </div>
        <div class="scoring-pill-badge">
          <span class="lock-icon">🔍</span> Rule 1 & Weighted Model
        </div>
      </div>

      <div class="scoring-grid-layout">
        <div class="scoring-weights-card">
          <div class="weights-header">
            <h3>Customise Group Weights</h3>
            <button class="btn btn-sm btn-ghost" id="btn-reset-weights">Reset to Defaults</button>
          </div>
          <p class="weights-helper">Adjust weights to recalibrate scores dynamically across all feasible destinations.</p>

          <div class="sliders-list">
            ${SCORING_FACTORS.map(factor => `
              <div class="weight-slider-row">
                <div class="slider-label-wrap">
                  <span class="factor-name">${factor.name}</span>
                  <span class="factor-value" id="val-${factor.id}">${weights[factor.id]}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="50"
                  step="5"
                  value="${weights[factor.id]}"
                  class="weight-range-input"
                  data-factor="${factor.id}"
                  aria-label="${factor.name} weight"
                />
                <div class="factor-meaning">${factor.meaning}</div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="scoring-results-column">
          <h3 class="column-title">Feasibility-Gated Algorithmic Rank</h3>

          <div class="dest-cards-stack">
            ${calculatedDestinations.map((dest, rankIdx) => `
              <div class="dest-score-card ${rankIdx === 0 && dest.feasible ? 'is-top-match' : ''} ${!dest.feasible ? 'is-infeasible' : ''}">
                <div class="dest-card-top">
                  <div class="dest-info">
                    <div class="rank-badge">${!dest.feasible ? '⛔ Blocked by Hard Constraint' : (rankIdx === 0 ? '👑 #1 Feasible Match' : `#${rankIdx + 1} Feasible Alternative`)}</div>
                    <h4 class="dest-name">${dest.name}</h4>
                    <div class="dest-quick-stats">
                      <span>🌤️ ${dest.weather}</span>
                      <span>👥 ${dest.crowd} Crowd</span>
                      <span>💰 ${dest.estCost}</span>
                    </div>
                  </div>

                  <div class="score-radial-wrap">
                    <div class="score-number">${dest.currentScore}</div>
                    <div class="score-unit">/100</div>
                  </div>
                </div>

                <div class="factor-mini-bars">
                  <div class="mini-bar-item">
                    <span class="mini-bar-name">Pref Fit</span>
                    <div class="bar-track"><div class="bar-fill" style="width: ${dest.rawScores.prefFit}%;"></div></div>
                    <span class="mini-bar-val">${dest.rawScores.prefFit}</span>
                  </div>
                  <div class="mini-bar-item">
                    <span class="mini-bar-name">Budget Fit</span>
                    <div class="bar-track"><div class="bar-fill ${dest.rawScores.budgetFit < 50 ? 'bar-alert' : ''}" style="width: ${dest.rawScores.budgetFit}%;"></div></div>
                    <span class="mini-bar-val">${dest.rawScores.budgetFit}</span>
                  </div>
                  <div class="mini-bar-item">
                    <span class="mini-bar-name">Availability</span>
                    <div class="bar-track"><div class="bar-fill" style="width: ${dest.rawScores.availability}%;"></div></div>
                    <span class="mini-bar-val">${dest.rawScores.availability}</span>
                  </div>
                </div>

                <div class="explainability-box">
                  <div class="explain-title">💡 Dynamic Score Breakdown:</div>
                  <ul class="explain-list">
                    ${(dest.dynamicReasons || []).map(r => `<li>${r}</li>`).join('')}
                  </ul>
                </div>

                ${rankIdx === 0 && dest.feasible ? `
                  <div class="top-match-footer">
                    <span class="consensus-tag">✓ Passes All Hard Constraints</span>
                    <button class="btn btn-sm btn-primary" id="btn-view-itinerary-shortcut">
                      View Generated 4-Day Itinerary →
                    </button>
                  </div>
                ` : ''}
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('.weight-range-input').forEach(input => {
    input.addEventListener('input', (e) => {
      const factorId = e.target.getAttribute('data-factor');
      appState.updateWeight(factorId, e.target.value);
    });
  });

  container.querySelector('#btn-reset-weights')?.addEventListener('click', () => {
    appState.resetWeights();
  });

  container.querySelector('#btn-view-itinerary-shortcut')?.addEventListener('click', () => {
    appState.setActiveTab('itinerary');
  });
}
