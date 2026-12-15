import com.google.gson.*;
import java.nio.file.*;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.*;
public class StateUpdateData {
 public static void main(String[] args)throws Exception {
  SharedConstants.tryDetectVersion();Bootstrap.bootStrap();
  if(!SharedConstants.getCurrentVersion().name().equals("26.1.2"))throw new IllegalStateException("Expected 26.1.2");
  var leafLogs=FallingBlockData.tag("block","prevents_nearby_leaf_decay");
  var posts=FallingBlockData.tag("block","wall_post_override");
  JsonObject root=new JsonObject();JsonArray instruments=new JsonArray(),above=new JsonArray(),logs=new JsonArray(),wallPosts=new JsonArray(),extended=new JsonArray();
  JsonObject heads=new JsonObject();
  for(var state:Block.BLOCK_STATE_REGISTRY){
   String name=BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
   if(state.is(Blocks.PISTON_HEAD))heads.addProperty(state.getValue(net.minecraft.world.level.block.state.properties.BlockStateProperties.FACING).getSerializedName()+":"+state.getValue(net.minecraft.world.level.block.state.properties.BlockStateProperties.PISTON_TYPE).getSerializedName()+":"+state.getValue(net.minecraft.world.level.block.state.properties.BlockStateProperties.SHORT),Block.getId(state));
   extended.add(state.hasProperty(net.minecraft.world.level.block.piston.PistonBaseBlock.EXTENDED)?Block.getId(state.setValue(net.minecraft.world.level.block.piston.PistonBaseBlock.EXTENDED,true)):Block.getId(state));
   instruments.add(state.instrument().getSerializedName());above.add(state.instrument().worksAboveNoteBlock());logs.add(leafLogs.contains(name));wallPosts.add(posts.contains(name));
  }
  root.add("instruments",instruments);root.add("above",above);root.add("logs",logs);root.add("wall_posts",wallPosts);root.add("extended",extended);root.add("heads",heads);
  Files.writeString(Path.of(args[0]),root.toString());
 }
}
