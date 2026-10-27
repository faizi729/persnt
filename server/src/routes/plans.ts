import { Router } from 'express';

import { env } from '../env';

/**
 * Pricing shown inside the app. Keeping it on the server means a price change
 * does not need a store release. Prices are in rupees and include 18% GST, the
 * way Indian customers see them.
 */
export const plansRouter = Router();

plansRouter.get('/plans', (_req, res) => {
  const monthlyGross = env.PRO_PRICE_MONTHLY_INR;
  const yearlyGross = env.PRO_PRICE_YEARLY_INR;

  res.json({
    currency: 'INR',
    region: 'IN',
    gstPercent: env.GST_PERCENT,
    plans: [
      {
        id: 'free',
        name: 'Free',
        price: { monthly: 0, yearly: 0 },
        dailyAiEntitlement: env.FREE_DAILY_AI_ENTRIES,
        features: [
          'Say or type any task, in any language',
          'Reminders before and at the time',
          'Calendar events and alarms',
          'Milestone tracking and check-ins',
        ],
      },
      {
        id: 'pro',
        name: 'Pro',
        price: { monthly: monthlyGross, yearly: yearlyGross },
        dailyAiEntitlement: env.PRO_DAILY_AI_ENTRIES,
        fairUseNote: `Fair use of about ${env.PRO_DAILY_AI_ENTRIES} AI entries a day.`,
        paymentMethod: 'UPI Autopay',
        features: [
          `${env.PRO_DAILY_AI_ENTRIES} AI entries a day instead of ${env.FREE_DAILY_AI_ENTRIES}`,
          'Long multi-step plans',
          'Priority AI speed',
          'Support that answers in a day',
        ],
      },
    ],
    economics: buildEconomics(monthlyGross),
  });
});

/**
 * A transparent margin estimate for the business side of the product. Not shown
 * to customers; used by the admin view and by whoever sanity-checks pricing.
 */
function buildEconomics(monthlyGross: number) {
  const net = monthlyGross / (1 + env.GST_PERCENT / 100);
  const storeFee = net * (env.PLAY_STORE_FEE_PERCENT / 100);
  const aiCostNormalUser = 15;
  const aiCostHeavyUser = 30;

  return {
    note: 'Estimate only. Verify against the Sarvam dashboard before launch.',
    grossMonthlyInr: round(monthlyGross),
    netOfGstInr: round(net),
    gstInr: round(monthlyGross - net),
    playStoreFeeInr: round(storeFee),
    netAfterFeesInr: round(net - storeFee),
    estimatedAiCostPerUserInr: { normal: aiCostNormalUser, heavy: aiCostHeavyUser },
    estimatedContributionInr: {
      normal: round(net - storeFee - aiCostNormalUser),
      heavy: round(net - storeFee - aiCostHeavyUser),
    },
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
