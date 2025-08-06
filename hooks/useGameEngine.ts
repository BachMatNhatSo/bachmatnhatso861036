


import React, { useState, useEffect, useCallback } from 'react';
import { useSettings } from './useSettings';
import { WorldCreationState, GameState, GameTurn, CharacterStats, NPC, NPCUpdate, CharacterStat, CharacterStatUpdate, Skill, LustModeFlavor } from '../types';
import * as storytellerService from '../services/GeminiStorytellerService';
import * as GameSaveService from '../services/GameSaveService';


/**
 * Converts an array of stat updates from the AI into the CharacterStats object format used by the game state.
 * @param updates - The array of stat update objects from the AI.
 * @returns A CharacterStats object.
 */
function convertStatUpdatesArrayToObject(updates: CharacterStatUpdate[]): CharacterStats {
    const statsObject: CharacterStats = {};
    if (!updates || !Array.isArray(updates)) {
        return statsObject;
    }
    for (const update of updates) {
        // The statName is the key, the rest of the object is the value
        const { statName, ...restOfStat } = update;
        if (statName) {
            statsObject[statName] = restOfStat;
        }
    }
    return statsObject;
}


function applyNpcUpdates(currentNpcs: NPC[], updates: NPCUpdate[]): NPC[] {
    let newNpcList = [...currentNpcs];

    updates.forEach(update => {
        // Post-Processing and Data Standardization Mechanism:
        // Filter out any stat named 'status' to prevent AI Core from overstepping its role.
        if (update.payload && Array.isArray(update.payload.stats)) {
            update.payload.stats = update.payload.stats.filter(
                stat => stat.statName.toLowerCase().trim() !== 'status'
            );
        }

        const index = newNpcList.findIndex(npc => npc.id === update.id);

        switch (update.action) {
            case 'CREATE':
                // Extra safety check: only create if ID doesn't already exist.
                if (index === -1 && update.payload) {
                    const { stats: statsArray, ...otherPayload } = update.payload;
                    const statsObject = convertStatUpdatesArrayToObject(statsArray || []);
                    
                    const newNpc: NPC = {
                        ...(otherPayload as Omit<NPC, 'id'>), // Cast to ensure base properties are there
                        id: update.id,
                        stats: Object.keys(statsObject).length > 0 ? statsObject : undefined,
                        isProtected: otherPayload.isProtected || false, // Initialize as false
                    };

                    newNpcList.push(newNpc);
                }
                break;
            case 'UPDATE':
                if (index !== -1 && update.payload) {
                    const existingNpc = newNpcList[index];
                    const { stats: newStatsArray, ...otherPayload } = update.payload;

                    const newStatChanges = convertStatUpdatesArrayToObject(newStatsArray || []);
                    
                    // Deep merge stats
                    const updatedStats = {
                        ...(existingNpc.stats || {}),
                        ...newStatChanges
                    };

                    newNpcList[index] = {
                        ...existingNpc,
                        ...otherPayload,
                        // Only assign stats if there are any, to avoid empty {}
                        stats: Object.keys(updatedStats).length > 0 ? updatedStats : undefined
                    };
                }
                break;
            case 'DELETE':
                if (index !== -1) {
                    // **Critical change**: Do not delete protected NPCs
                    const npcToDelete = newNpcList[index];
                    if (npcToDelete.isProtected) {
                        break; // Skip deletion
                    }
                    newNpcList.splice(index, 1);
                }
                break;
        }
    });

    return newNpcList;
}

/**
 * Processes a single set of stats for evolutions and duration decrements.
 * This function is the core of the new Dynamic State System.
 */
function processSingleStatSet(currentStats: CharacterStats): CharacterStats {
    const newStats: CharacterStats = {};
    const statsToAdd: CharacterStats = {};

    // First, iterate to check for evolutions
    for (const key in currentStats) {
        if (Object.prototype.hasOwnProperty.call(currentStats, key)) {
            const stat = currentStats[key];
            
            // Check for evolution trigger
            if (stat.evolution && stat.duration !== undefined && stat.duration <= stat.evolution.after) {
                 // Evolution happens, create the new stat
                 const newEvolvedStat: CharacterStat = {
                     value: stat.evolution.withValue,
                     duration: stat.evolution.withDuration,
                 };
                 statsToAdd[stat.evolution.becomes] = newEvolvedStat;
                 // The old stat will not be copied to newStats, effectively deleting it.
            } else {
                // If no evolution, keep the stat for now
                newStats[key] = { ...stat };
            }
        }
    }

    // Now, decrement durations for the remaining stats
    for (const key in newStats) {
         const stat = newStats[key];
         if (stat.duration && stat.duration > 1) {
             newStats[key] = { ...stat, duration: stat.duration - 1 };
         } else if (stat.duration === 1) {
             // Stat expires, so we delete it
             delete newStats[key];
         }
    }
    
    // Finally, add the newly evolved stats
    return { ...newStats, ...statsToAdd };
}


function processEndOfTurnStatChanges(
    playerStats: CharacterStats,
    npcs: NPC[]
): { newPlayerStats: CharacterStats; newNpcs: NPC[] } {
    const newPlayerStats = processSingleStatSet(playerStats);
    
    const newNpcs = npcs.map(npc => {
        if (npc.stats) {
            return { ...npc, stats: processSingleStatSet(npc.stats) };
        }
        return npc;
    });

    return { newPlayerStats, newNpcs };
}


export function useGameEngine(
    initialData: WorldCreationState | GameState | null,
    settingsHook: ReturnType<typeof useSettings>
) {
    const [gameState, setGameState] = useState<GameState | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [lastTurnTokenCount, setLastTurnTokenCount] = useState(0);
    const [totalTokenCount, setTotalTokenCount] = useState(0);
    const [skillToLearn, setSkillToLearn] = useState<Skill | null>(null);
    const [npcToDelete, setNpcToDelete] = useState<NPC | null>(null);

    const { geminiService } = settingsHook;

    const initializeGame = useCallback(async () => {
        // If it's a loaded game, gameState might already be set. If so, do nothing.
        if (gameState && 'history' in gameState) return;
        
        if (!initialData) {
            setError("Không có dữ liệu để bắt đầu game.");
            setIsLoading(false);
            return;
        }
        
        setIsLoading(true);
        setError(null);

        // Handle loading from a save file
        if ('history' in initialData) {
            // Backward compatibility for saves
            if (!initialData.plotChronicle) {
              initialData.plotChronicle = '';
            }
            if (!Array.isArray(initialData.playerSkills)) {
              initialData.playerSkills = [];
            }
            // Ensure isProtected is not undefined for old saves
            initialData.npcs = initialData.npcs.map(npc => ({ ...npc, isProtected: !!npc.isProtected }));

            setGameState(initialData);
            const totalTokens = initialData.history.reduce((sum, turn) => sum + (turn.tokenCount || 0), 0);
            setTotalTokenCount(totalTokens);
            setLastTurnTokenCount(initialData.history[initialData.history.length - 1]?.tokenCount || 0);
            setIsLoading(false);
            return;
        }

        // Handle creating a new game
        const worldState = initialData;

        if (!geminiService) {
            setError("Dịch vụ Gemini chưa được khởi tạo. Vui lòng kiểm tra lại thiết lập.");
            setIsLoading(false);
            return;
        }

        try {
            const { initialTurn, initialPlayerStatUpdates, initialNpcUpdates, initialPlayerSkills, plotChronicle } = await storytellerService.initializeStory(worldState, geminiService);

            const initialPlayerStats = convertStatUpdatesArrayToObject(initialPlayerStatUpdates);
            const initialNpcs = applyNpcUpdates([], initialNpcUpdates);

            const newState: GameState = {
                history: [initialTurn],
                playerStats: initialPlayerStats,
                worldContext: worldState,
                npcs: initialNpcs,
                playerSkills: initialPlayerSkills,
                plotChronicle: plotChronicle,
            };
            setGameState(newState);

            const tokenCount = initialTurn.tokenCount || 0;
            setLastTurnTokenCount(tokenCount);
            setTotalTokenCount(tokenCount);

        } catch (e: any) {
            console.error("Lỗi khởi tạo game:", e);
            setError(e.message || "AI gặp lỗi không xác định khi bắt đầu câu chuyện.");
        } finally {
            setIsLoading(false);
        }
    }, [initialData, geminiService, gameState]);

    useEffect(() => {
        // Only auto-initialize if it's a loaded game state
        if (initialData && 'history' in initialData) {
            initializeGame();
        } else {
            // For new games, we wait for the parent component to call initializeGame.
            // We set loading to false so the UI doesn't show a loader forever.
            setIsLoading(false);
        }
    }, [initialData]);


    const handlePlayerChoice = async (choice: string, isLogicModeOn: boolean, lustModeFlavor: LustModeFlavor | null) => {
        if (!gameState || !geminiService) return;

        setIsLoading(true);
        setError(null);

        // Process evolutions and durations from the PREVIOUS turn before sending data to AI
        const { newPlayerStats: processedPlayerStats, newNpcs: processedNpcs } = processEndOfTurnStatChanges(gameState.playerStats, gameState.npcs);

        try {
            const stateForAI: GameState = {
                ...gameState,
                playerStats: processedPlayerStats,
                npcs: processedNpcs,
            };

            const { newTurn, playerStatUpdates, npcUpdates, newlyAcquiredSkill, newPlotChronicle } = await storytellerService.continueStory(stateForAI, choice, geminiService, isLogicModeOn, lustModeFlavor);

            // Apply NPC updates, which now includes their stat changes
            const updatedNpcs = applyNpcUpdates(processedNpcs, npcUpdates);
            
            // Apply the new player stat updates from this turn
            const playerStatChanges = convertStatUpdatesArrayToObject(playerStatUpdates);
            const newPlayerStats = { ...processedPlayerStats, ...playerStatChanges };


            const newState: GameState = {
                ...gameState,
                history: [...gameState.history, newTurn],
                playerStats: newPlayerStats,
                npcs: updatedNpcs,
                plotChronicle: newPlotChronicle,
            };
            setGameState(newState);

            const tokenCount = newTurn.tokenCount || 0;
            setLastTurnTokenCount(tokenCount);
            setTotalTokenCount(prev => prev + tokenCount);

            if (newlyAcquiredSkill) {
                setSkillToLearn(newlyAcquiredSkill);
            }

        } catch (e: any) {
            console.error("Lỗi xử lý lựa chọn:", e);
             // The error from the service layer is now detailed enough to be displayed directly.
            setError(e.message || "AI gặp lỗi không xác định khi tiếp nối câu chuyện.");
        } finally {
            setIsLoading(false);
        }
    };
    
    const confirmLearnSkill = (skill: Skill) => {
        if (!gameState) return;
        setGameState(prevState => {
            if (!prevState) return null;
            
            const cleanedStats: CharacterStats = {};
            const baseSkillName = skill.name;

            for (const key in prevState.playerStats) {
                // Check if the current key is a version of the skill being learned.
                // This includes:
                // 1. The base name itself (e.g., "Độc Long Chi Lực") from manual add
                // 2. Any stashed version (e.g., "Bí kíp: Độc Long Chi Lực")
                const isStashedVersion = key.startsWith('Bí kíp:') && key.includes(baseSkillName);
                const isBaseVersion = key === baseSkillName;

                // If it's NOT a version to be removed, keep it.
                if (!isStashedVersion && !isBaseVersion) {
                    cleanedStats[key] = prevState.playerStats[key];
                }
            }
            
            // Add the new, unified "Lĩnh ngộ:" (learned) stat.
            cleanedStats[`Lĩnh ngộ: ${baseSkillName}`] = { value: 'Đã học', duration: 999 };
    
            return {
                ...prevState,
                // Only add skill to playerSkills if it's not already there to prevent duplicates.
                playerSkills: prevState.playerSkills.some(s => s.name === baseSkillName) 
                    ? prevState.playerSkills 
                    : [...prevState.playerSkills, skill],
                playerStats: cleanedStats,
            };
        });
        setSkillToLearn(null);
    };
    
    const declineLearnSkill = (skill: Skill) => {
        if (!gameState) return;
        setGameState(prevState => {
            if (!prevState) return null;
            
            const newStats: CharacterStats = {};
            const baseSkillName = skill.name;

            // Copy all stats except the base version of the skill being stashed.
            // This ensures the "Chưa khám phá" state is removed.
            for (const key in prevState.playerStats) {
                if (key !== baseSkillName) {
                    newStats[key] = prevState.playerStats[key];
                }
            }
            
            // Add the new "Bí kíp" (stashed) version.
            const stashKey = `Bí kíp: ${baseSkillName}`;
            // Only add if it doesn't already exist to be safe.
            if (!newStats[stashKey]) {
                newStats[stashKey] = { value: 'Chưa học' };
            }

            return {
                ...prevState,
                playerStats: newStats,
            };
        });
        setSkillToLearn(null);
    };

    const manuallyAcquireSkill = async (statName: string) => {
        if (!gameState || !geminiService) return;

        setIsLoading(true);
        setError(null);
        
        try {
            const generatedSkill = await storytellerService.generateSkillFromStat(
                statName,
                gameState.worldContext,
                geminiService
            );
            
            setSkillToLearn(generatedSkill);

        } catch (e: any) {
            console.error("Lỗi lĩnh ngộ kỹ năng:", e);
            setError(e.message || "AI gặp lỗi không xác định khi tạo kỹ năng.");
        } finally {
            setIsLoading(false);
        }
    };
    
    const createPowerFromDescription = async (name: string, description: string) => {
        if (!gameState || !geminiService) return;

        setIsLoading(true);
        setError(null);
        
        try {
            const generatedSkill = await storytellerService.generateSkillFromUserInput(
                name,
                description,
                gameState.worldContext,
                geminiService
            );
            
            setSkillToLearn(generatedSkill);

        } catch (e: any) {
            console.error("Lỗi khi sáng tạo năng lực:", e);
            setError(e.message || "AI gặp lỗi không xác định khi kiến tạo năng lực.");
        } finally {
            setIsLoading(false);
        }
    };

    const triggerSaveToFile = () => {
        if (gameState) {
            GameSaveService.saveToFile(gameState);
        }
    };

    const toggleNpcProtection = (npcId: string) => {
        setGameState(prevState => {
            if (!prevState) return null;

            const newNpcs = prevState.npcs.map(npc => {
                if (npc.id === npcId) {
                    return { ...npc, isProtected: !npc.isProtected };
                }
                return npc;
            });

            return { ...prevState, npcs: newNpcs };
        });
    };
    
    // --- Manual NPC Deletion ---
    const requestNpcDeletion = (npcId: string) => {
        const npc = gameState?.npcs.find(n => n.id === npcId);
        if (npc) {
            setNpcToDelete(npc);
        }
    };

    const cancelNpcDeletion = () => {
        setNpcToDelete(null);
    };

    const confirmNpcDeletion = () => {
        if (!gameState || !npcToDelete) return;
        
        setGameState(prevState => {
            if (!prevState) return null;
            const newNpcs = prevState.npcs.filter(npc => npc.id !== npcToDelete.id);
            return { ...prevState, npcs: newNpcs };
        });

        setNpcToDelete(null); // Close the modal
    };

    return { gameState, isLoading, error, handlePlayerChoice, initializeGame, lastTurnTokenCount, totalTokenCount, triggerSaveToFile, skillToLearn, confirmLearnSkill, declineLearnSkill, manuallyAcquireSkill, createPowerFromDescription, toggleNpcProtection, npcToDelete, requestNpcDeletion, confirmNpcDeletion, cancelNpcDeletion };
}