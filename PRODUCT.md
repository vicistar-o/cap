# Community Agent Program — Product Specification

**Community Agent Program**  — Community Agent Network
*The hand that works. The hand that earns.*
---

## 1. Overview

Community Agent Program is a community agent network for Nigerians aged 51 and above. Members join with a one-time capital stake, receive a member credential, and earn through three real actions: **referring** a friend, **contributing** daily, and **participating** weekly. Earnings are paid in cash and credits, on a predictable rhythm, with a clear capital-refund path.

**Positioning:** A digital cooperation circle with an agent model — built for traders, retirees, church groups, and market associations. Trust travels by voice and face, so Community Agent Program is WhatsApp-first, low-data, and introduction-driven. It is not "an app for the young." It is for people who already run their own circles.

---

## 2. Design Principles

These seven values govern every feature. They are the product's soul.

1. **Earnings follow action.** Real contributions earn real rewards. Nothing is handed out without a reason.
2. **Milestones are countable.** "Bring 3, bring 4, bring 5" — staircases, not rates. Effort justifies reward.
3. **Payouts are predictable.** Weekly Wednesday rhythm (payday culture). The door is always open; it only narrows.
4. **Credits create belonging.** Daily habit, draw entries, boosts — credits make members feel invested, not empty.
5. **Identity is dignified.** "Agent," "hand," seniority recognition. Age is status, and status is rewarded.
6. **Choice is commitment.** Members pick their tier; autonomy increases ownership. Upgrades feel like completion, not restart.
7. **The catch is visible.** A transparent earnings page. When the catch is fair and seen, nobody hunts for a hidden one.

---

## 3. Membership Tiers

| | **Starter** ₦15,000 | **Agent** ₦45,000 | **Elder** ₦90,000 |
|---|---|---|---|
| Member credential | Digital card | Digital card + certificate | Physical card + certificate |
| Referral reward | ₦6,000 *(₦4,500 cash + ₦1,500 credits)* | ₦12,000 *(₦9,000 + ₦3,000)* | ₦18,000 *(₦12,000 + ₦6,000)* |
| Milestone recovery | 3 referrals | 4 referrals | 5 referrals |
| Daily contribution slots | 1 | 3 | 6 |
| Weekly draw | Standard | Priority | Guaranteed seat |
| Growth lock eligibility | At 3+ referrals | At 1+ referral | Immediate |
| Team drip | — | ₦1,000 credits when a referred member earns | ₦1,000 credits when a referred member earns |
| Capital refund | 90 days | 90 days | 90 days |

**Tier design rationale:**
- **Choice, not pressure.** Three tiers make the entry feel approachable (anchoring) and give members ownership (autonomy). The question *"which tier?"* is itself a commitment — when she answers, she is already in.
- **The ladder is the story.** Recovery at 3 → 4 → 5 tells its own tale: each tier asks one more, and one more is achievable. Everyone knows three friends.
- **Upgrades are completion.** "You are already Agent — ₦45,000 more and you are Elder." No new decision, just finishing what she started.
- **Scarcity where it helps.** "Elder slots: 200." Scarcity converts deliberation into decision.

---

## 4. Earnings Model

### A. Referral reward — the cash engine
One-time reward per verified new member, paid in two tranches:
- **Instant portion:** ₦4,500 / ₦9,000 / ₦12,000 — released same day. *Speed is trust. The first payout is the conversion moment.*
- **Activity bonus:** ₦1,500 / ₦3,000 / ₦6,000 — released after 7 days if the new member has completed 3+ daily contributions. *Anti-fraud, and it feels like a gift ("your bonus grew"), not a delay.*

### B. Daily contributions — the credit engine
Check in, share the poster/link, refer. Each completed contribution earns **credits**. Credits buy:
- Weekly draw entries
- Contribution-slot boosts
- Directory boosts (her shop/name listing)
- Growth-lock bonus

Credits create the daily habit and the sense of belonging. **Cash comes from referrals and draws; credits keep her active.**

### C. Weekly community draw
Funded by the program margin. Activity-eligible (3+ contributions that week). Real prizes, real winners, screenshot-ready. A monthly **grand draw** for top referrers gives ceiling-chasers a target.

### D. Growth lock (optional)
Winners and members with 3+ referrals may lock cash balances for 30 days in exchange for **+10% credits**. Optional reward, never a requirement. *A reward smells like a prize; a requirement smells like a gate.*

### E. Capital refund
Member capital is refundable after 90 days. **The exit door is always open.** Refundability converts fear into action: she can leave, so she stays.

---

## 5. Trust Framework

- **Transparent earnings page.** How money moves: stake → referral reward → credits & draw → program margin. Visible catch, fair catch.
- **Predictable payouts.** Threshold ₦2,000; weekly Wednesday batch; review above ₦20,000. The door narrows but never closes.
- **One verified identity.** Phone-verified member ID. Self-referral earns credits only, never cash.
- **Weekly proof.** Public totals — *"This week: ₦X paid to Y members."* Real numbers travel further than promises.
- **Dignity.** Agent card, certificate, seniority recognition. Elders rotate first. She is not a "user"; she is an **agent**.

---

## 6. Sustainability Guardrails (operator discipline)

| Temptation | Rule |
|---|---|
| Inflate referral rewards to buy growth | **Margin is sacred.** Growth comes from members preaching, not from inflation. |
| Freeze withdrawals under pressure | **Pay on schedule.** Adaptive scheduling slows batches; it never freezes. |
| Charge a fee to exit | **No exit fee.** Capital refund is always available. |
| Fabricate a contribution to save cost | **Contributions are real.** Check in, share, refer — never fake. |
| Trust the name | **The name can rotate; the engine is permanent.** |

---

## 7. Edge Cases & Guards

| Risk | Guard |
|---|---|
| Self-referral (two phones) | One ID per phone; self-referral earns credits only. |
| Inactive new members | Activity bonus (tranche 2) requires 3+ contributions within 7 days. |
| Members recover and stop referring | Team drip: when a referred member earns, the upline earns ₦1,000 credits — keeps her coaching her downline. |
| Draw skepticism | Activity-eligible; real winners published weekly with screenshots. |
| Withdrawal pressure | Threshold + weekly batch + open refund door. |
| Tier fatigue | Upgrades are completion; new tiers are added only after trust is proven. |
| "My friend used me" | Every stay-earner gets something real: referral reward, credits, draw, directory listing. Nobody leaves empty. |

---

## 8. Launch Checklist

- [ ] CAC registration (community services / information services)
- [ ] Member ID system (phone-verified, one per phone)
- [ ] Payment rails (Paystack / Flutterwave bank transfer; USSD fallback for low-data members)
- [ ] Referral ledger (tranche rules: instant + activity bonus)
- [ ] Credit ledger (earn: check-in, share, refer, team drip · burn: draw entry, boost, lock bonus)
- [ ] Payout engine (threshold ₦2,000 · Wednesday batch · review > ₦20,000)
- [ ] Draw engine (activity-eligible · weekly + monthly grand)
- [ ] Growth lock (30-day · +10% credits · optional)
- [ ] Capital refund timer (90-day)
- [ ] Member card (digital → physical for Elder)
- [ ] Transparent earnings page
- [ ] WhatsApp assets: poster, introduction card, winner pack *(scripts later)*
- [ ] Launch circle: first 100 members → **fast first payouts** *(they are the preachers)*

---

## 9. Open Decisions

1. **Final name** — Community Agent Program recommended; alternatives listed above.
2. **Launch circle** — church group / market association / age group.
3. **Voice-note & poster scripts** — the one-breath pitch: *"Pay fifteen. Bring three. Collect eighteen."*
4. **Payment rail** — Paystack vs Flutterwave; USSD partner.
5. **Draw prize ladder** — weekly ₦5,000 / ₦10,000 / ₦25,000; monthly grand ₦50,000.

---

## 10. Builder Notes

Build the engine, not the story:

- **Member** = phone-verified ID + tier + capital stake + referral code.
- **Ledgers:** referral (tranche rules) · credit (earn/burn) · payout (threshold/batch/review) · lock (30-day timer) · refund (90-day timer).
- **Draw:** activity-eligible (3+ contributions), funded by margin, weekly + monthly grand.
- **Surfaces:** member card · earnings page · payout history · draw results · referral tree (2 levels).
- **Anti-fraud:** one phone = one ID; self-referral = credits only; activity bonus gated on 3+ contributions.
- **Payout rhythm:** same-day instant tranche; Wednesday batch; manual review above ₦20,000.

