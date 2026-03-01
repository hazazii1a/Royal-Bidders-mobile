
'use client';

import { useLocalization } from "@/hooks/useLocalization";
import { Button } from "./ui/button";
import { Label } from "./ui/label";

export function LanguageSwitcher() {
    const { language, setLanguage, t } = useLocalization();

    return (
        <div className="flex items-center justify-between rounded-lg border p-3 shadow-sm">
            <div className="space-y-0.5">
                <Label className="font-semibold">{t('lobby.settings.language_label')}</Label>
                <p className="text-xs text-muted-foreground">{t('lobby.settings.language_description')}</p>
            </div>
            <div className="flex gap-2">
                <Button 
                    variant={language === 'en' ? 'default' : 'outline'}
                    onClick={() => setLanguage('en')}
                    size="sm"
                >
                    English
                </Button>
                <Button
                    variant={language === 'ar' ? 'default' : 'outline'}
                    onClick={() => setLanguage('ar')}
                    size="sm"
                >
                    العربية
                </Button>
            </div>
        </div>
    );
}
