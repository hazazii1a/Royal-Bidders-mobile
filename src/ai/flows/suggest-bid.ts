// src/ai/flows/suggest-bid.ts
'use server';
/**
 * @fileOverview A bidding suggestion AI agent.
 *
 * - suggestBid - A function that suggests a bid based on the player's hand and the current game state.
 * - SuggestBidInput - The input type for the suggestBid function.
 * - SuggestBidOutput - The return type for the suggestBid function.
 */

import {ai} from '@/ai/genkit';
import {z} from 'genkit';

const SuggestBidInputSchema = z.object({
  hand: z
    .array(z.string())
    .length(4)
    .describe('An array of 4 strings representing the ranks of the cards in the player hand. e.g., ["K", "K", "Q", "8"]'),
  currentBid: z
    .number()
    .describe('The current highest bid in the round. If no bids have been made yet, this will be 0.'),
  playerBalance: z
    .number()
    .describe('The player balance.'),
  roundNumber: z
    .number()
    .describe('The current round number.'),
  totalRounds: z
    .number()
    .describe('The total number of rounds in the game.'),
  language: z
    .enum(['en', 'ar'])
    .describe('The language for the output reasoning.'),
});
export type SuggestBidInput = z.infer<typeof SuggestBidInputSchema>;

const SuggestBidOutputSchema = z.object({
  suggestedBid: z
    .number()
    .describe('The AI suggested bid.  Should be greater than currentBid if the AI suggests to bid, or -1 if the AI suggests to fold.'),
  reasoning: z
    .string()
    .describe('The AI reasoning for the suggested bid.'),
});
export type SuggestBidOutput = z.infer<typeof SuggestBidOutputSchema>;

export async function suggestBid(input: SuggestBidInput): Promise<SuggestBidOutput> {
  return suggestBidFlow(input);
}

const prompt = ai.definePrompt({
  name: 'suggestBidPrompt',
  input: {schema: SuggestBidInputSchema},
  output: {schema: SuggestBidOutputSchema},
  prompt: `You are a strategic AI assistant for a high-stakes bidding game called "Royal Bidders". Your role is to advise a player on their best move. Your response must be in the following language: {{language}}.

**Game Rules:**
- Card Values (for tie-breaking): A=10, 10=9, K=8, Q=7, J=6, 9=5, 8=4, 7=3. A is highest.
- Hand Strength Hierarchy (strongest to weakest):
  1.  **Four of a Kind:** Four cards of the same rank (e.g., Q, Q, Q, Q).
  2.  **Three of a Kind:** Three cards of the same rank (e.g., J, J, J, 8).
  3.  **Two Pair:** Two different pairs (e.g., K, K, 7, 7).
  4.  **One Pair:** Two cards of the same rank (e.g., A, A, K, 9).
  5.  **High Card:** No pairs. The hand is valued by its highest card.

**Tie-Breaking Rules:**
- **Hand Type:** The primary comparison is always the hand type (e.g., Two Pair always beats One Pair).
- **Four/Three of a Kind:** The higher-ranking set wins. (e.g., K,K,K,2 beats Q,Q,Q,A).
- **Two Pair:** First, compare the higher-ranking pair. If they are equal, compare the lower-ranking pair. (e.g., A,A,7,7 beats K,K,Q,Q. And K,K,9,9 beats K,K,8,8).
- **One Pair:** If both players have pairs of the same rank, compare the highest-ranking kicker cards. If those are also equal, compare the next kicker. (e.g., with a pair of Aces, a hand with K,Q kickers beats a hand with K,9 kickers).
- **High Card:** The highest card wins. If tied, the next highest card is compared, and so on.

**Bidding Rules:**
- All bids must be in multiples of 1000.

Here's the current game state:
- Player's Hand: {{hand}}
- Player's Balance: \${{playerBalance}}
- Current Highest Bid: \${{currentBid}}
- Current Round: {{roundNumber}} of {{totalRounds}}

Your task is to analyze the situation and provide a suggested bid and a concise reasoning for your suggestion.

**Analysis Steps:**
1.  **Assess Hand Strength:** Evaluate the player's hand based on the hierarchy above.
    - Four of a Kind / Three of a Kind: Very Strong Hand. Be aggressive.
    - Two Pair: Strong Hand. Bid confidently.
    - One Pair (especially high pairs like A, 10, K): Decent Hand. Bid, but with caution.
    - Low Pair or just High Card: Weak Hand. Consider folding if the bid is high.
2.  **Consider Game Context:**
    - **Round Number:** Early rounds might allow for more speculative bids. In later rounds, play more conservatively with weak hands unless you are far behind.
    - **Current Bid vs. Balance:** Is the current bid a significant portion of the player's balance? A high bid increases risk.
3.  **Formulate Suggestion:**
    - **To Bid:** If bidding is viable, suggest a specific amount. It must be greater than \`currentBid\` and be a multiple of 1000. A good raise is typically 1.5x to 3x the previous raise, but be mindful of the hand strength and player balance.
    - **To Fold:** If the hand is too weak for the current bid, suggest folding by setting \`suggestedBid\` to -1.

**Output:**
Provide your reasoning and the suggested bid. The reasoning should be short (1-2 sentences) and explain your logic based on the hand's combination (e.g., "You have a strong Two Pair. It's worth raising."). The reasoning MUST be in the language specified ({{language}}).
`,
});

const suggestBidFlow = ai.defineFlow(
  {
    name: 'suggestBidFlow',
    inputSchema: SuggestBidInputSchema,
    outputSchema: SuggestBidOutputSchema,
  },
  async input => {
    const {output} = await prompt(input);
    return output!;
  }
);
