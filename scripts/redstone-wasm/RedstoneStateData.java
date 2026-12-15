import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.nio.file.Files;
import java.nio.file.Path;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.EmptyBlockGetter;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.piston.PistonBaseBlock;

public class RedstoneStateData {
    public static void main(String[] args) throws Exception {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        if (!SharedConstants.getCurrentVersion().name().equals("26.1.2"))
            throw new IllegalStateException("Expected Minecraft 26.1.2");
        JsonArray reactions = new JsonArray();
        JsonArray signalSources = new JsonArray();
        for (var state : Block.BLOCK_STATE_REGISTRY) {
            if (Block.getId(state) != reactions.size())
                throw new IllegalStateException("Non-contiguous official state IDs");
            int reaction = switch (state.getPistonPushReaction()) {
                case NORMAL, IGNORE -> 0;
                case BLOCK -> 1;
                case DESTROY -> 2;
                case PUSH_ONLY -> 3;
            };
            if (state.is(Blocks.PISTON) || state.is(Blocks.STICKY_PISTON))
                reaction = state.getValue(PistonBaseBlock.EXTENDED) ? 1 : 0;
            if (state.is(Blocks.OBSIDIAN) || state.is(Blocks.CRYING_OBSIDIAN)
                || state.is(Blocks.RESPAWN_ANCHOR) || state.is(Blocks.REINFORCED_DEEPSLATE)
                || state.getDestroySpeed(EmptyBlockGetter.INSTANCE, BlockPos.ZERO) == -1.0F
                || ((state.is(Blocks.PISTON) || state.is(Blocks.STICKY_PISTON))
                    && state.getValue(PistonBaseBlock.EXTENDED)))
                reaction = 1;
            reactions.add(reaction);
            signalSources.add(state.isSignalSource());
        }
        JsonObject result = new JsonObject();
        result.addProperty("version", "26.1.2");
        result.add("piston_reactions", reactions);
        result.add("signal_sources", signalSources);
        Files.writeString(Path.of(args[0]), result.toString());
        System.out.println("Exported " + reactions.size() + " official piston reactions");
    }
}
