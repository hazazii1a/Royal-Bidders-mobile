import Image from 'next/image';
import { cn } from "@/lib/utils"
import type { HTMLAttributes } from 'react';

export function GameIcon({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("relative", className)} {...props}>
      <Image
        src="https://cdn.jsdelivr.net/gh/abdu200h/Royal-Bidders/royalbidicon.svg"
        alt="Game Icon"
        fill
        priority
      />
    </div>
  );
}
