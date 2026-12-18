CREATE TABLE "ReleaseNote" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "version" TEXT,
    "releasedOn" DATE,
    "added" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "changed" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "fixed" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "publishedAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReleaseNote_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReleaseNote_publication" CHECK (
        "publishedAt" IS NULL OR (
            "releasedOn" IS NOT NULL AND
            cardinality("added") + cardinality("changed") + cardinality("fixed") > 0
        )
    )
);

CREATE INDEX "ReleaseNote_publishedAt_idx" ON "ReleaseNote"("publishedAt");

-- These changes were developed separately. Editors confirm each rollout date.
INSERT INTO "ReleaseNote" ("title", "added", "changed", "fixed", "updatedAt") VALUES (
    'Deine Roadmap in der Projektübersicht',
    ARRAY['In der Projektübersicht kannst du eine der für dich freigegebenen Roadmaps auswählen.'],
    ARRAY[
        'Die Farben der Kategorien erscheinen im Zeitstrahl und in der Kachelansicht.',
        'Unter «Aktivität» findest du die jüngsten Änderungen deiner Roadmap.'
    ],
    ARRAY['Die Pfeile unter «Im Fokus» bleiben auch dann erreichbar, wenn du die Maus über die Grafik bewegst.'],
    CURRENT_TIMESTAMP
), (
    'Projekte schneller finden und Personen zuordnen',
    ARRAY['Unter «Was ist neu?» siehst du, wann sich die Roadmap geändert hat. Ein Punkt in der Navigation weist auf neue Einträge hin.'],
    ARRAY[
        'Als Admin kannst du Projekte nach Titel oder Leitung suchen und nach Kategorie, Status oder Termin filtern.',
        'Bei der Projektleitung und im Team kannst du das passende SharePoint-Konto auswählen. Die Vorschau zeigt das Profilbild oder die Initialen.'
    ],
    ARRAY[
        'Wenn das Profilbild auf der Projektseite fehlt, prüft die Roadmap auch das zentrale Personenverzeichnis.',
        'Kategorien mit Projekten oder Unterkategorien sind vor dem Löschen geschützt.'
    ],
    CURRENT_TIMESTAMP
);
