// This is an AI-powered bidding suggestion system that provides bidding suggestions based on the player's hand score and game probability.
'use server';

import {ai} from '@/ai/genkit';
import {z} from 'genkit';

const AiPlayerInputSchema = z.object({
  handScore: z.number().describe('The score of the player\'s hand.'),
  currentBid: z.number().describe('The current highest bid in the round.'),
  playerBalance: z.number().describe('The player\'s current balance.'),
  roundNumber: z.number().describe('The current round number.'),
  totalRounds: z.number().describe('The total number of rounds in the game.'),
  isBiddingTurn: z.boolean().describe('Whether it is the AI player\'s turn to bid.'),
});
export type AiPlayerInput = z.infer<typeof AiPlayerInputSchema>;

const AiPlayerOutputSchema = z.object({
  action: z.enum(['Bid', 'All-In', 'Fold']).describe('The AI player\'s action: Bid, All-In, or Fold.'),
  bidAmount: z.number().optional().describe('The amount the AI player wants to bid, only applicable if action is Bid.'),
});
export type AiPlayerOutput = z.infer<typeof AiPlayerOutputSchema>;

export async function getAiPlayerAction(input: AiPlayerInput): Promise<AiPlayerOutput> {
  return aiPlayerFlow(input);
}

const prompt = ai.definePrompt({
  name: 'aiPlayerPrompt',
  input: {schema: AiPlayerInputSchema},
  output: {schema: AiPlayerOutputSchema},
  prompt: `You are an AI bot playing a bidding game.

You are in round {{roundNumber}} of {{totalRounds}}.
Your current hand score is {{handScore}} and your balance is {{playerBalance}}.
The current highest bid is {{currentBid}}.
It is {{#if isBiddingTurn}}your turn to bid{{else}}not your turn to bid{{/if}}.

Based on this information, decide whether to Bid, All-In, or Fold.

If you choose to Bid, decide on a bid amount that is higher than the current bid but also reasonable given your hand score and balance. Be strategic, but make sure you are not too conservative.

Return your action and bid amount (if applicable) in the following JSON format:

Action: {{{{action}}}}
Bid Amount: {{{{bidAmount}}}}
`,
});

const aiPlayerFlow = ai.defineFlow(
  {
    name: 'aiPlayerFlow',
    inputSchema: AiPlayerInputSchema,
    outputSchema: AiPlayerOutputSchema,
  },
  async input => {
    const {output} = await prompt(input);
    return output!;
  }
);
