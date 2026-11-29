import com.google.gson.*;
import java.nio.file.*;
import java.util.*;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.core.registries.BuiltInRegistries;
import java.io.*;
import java.nio.charset.StandardCharsets;
import net.minecraft.world.level.block.*;

// Run with the official Java 26.1.2 client and libraries on the classpath.
public class FallingBlockData {
 static Set<String> tag(String registry,String name) throws Exception {
  Set<String> values=new HashSet<>();
  try(var input=FallingBlockData.class.getResourceAsStream("/data/minecraft/tags/"+registry+"/"+name+".json")) {
   if(input==null)throw new FileNotFoundException(registry+"/"+name);
   for(var entry:JsonParser.parseReader(new InputStreamReader(input,StandardCharsets.UTF_8)).getAsJsonObject().getAsJsonArray("values")) {
    String id=entry.isJsonPrimitive()?entry.getAsString():entry.getAsJsonObject().get("id").getAsString();
    if(id.startsWith("#minecraft:")) values.addAll(tag(registry,id.substring(11)));else values.add(id);
   }
  }
  return values;
 }
 public static void main(String[] args) throws Exception {
  SharedConstants.tryDetectVersion(); Bootstrap.bootStrap();
  if (!SharedConstants.getCurrentVersion().name().equals("26.1.2")) throw new IllegalStateException("Expected 26.1.2");
  JsonObject output=new JsonObject(); output.addProperty("version","26.1.2");
  JsonArray flags=new JsonArray(), fluids=new JsonArray(), kinds=new JsonArray(), concrete=new JsonArray();
  Set<String> water=tag("fluid","water"),fire=tag("block","fire");
  for(var state:Block.BLOCK_STATE_REGISTRY){
   var block=state.getBlock(); var fluid=state.getFluidState();
   int kind=block instanceof ConcretePowderBlock?2:block instanceof AnvilBlock?3:block instanceof DragonEggBlock?4:block instanceof BrushableBlock?5:block instanceof ScaffoldingBlock?6:block instanceof PointedDripstoneBlock?7:block instanceof FallingBlock?1:0;
   boolean isWater=water.contains(BuiltInRegistries.FLUID.getKey(fluid.getType()).toString());
   boolean isFree=state.isAir()||state.liquid()||state.canBeReplaced()||fire.contains(BuiltInRegistries.BLOCK.getKey(block).toString());
   int mask=(isFree?1:0)|(state.canBeReplaced()?2:0)|(isWater?4:0)|(fluid.isSource()&&isWater?8:0);
   flags.add(mask);fluids.add(Block.getId(fluid.createLegacyBlock()));kinds.add(kind);
   String name=BuiltInRegistries.BLOCK.getKey(block).toString();
   int solid=kind==2?Block.getId(BuiltInRegistries.BLOCK.getValue(net.minecraft.resources.Identifier.parse(name.replace("_powder",""))).defaultBlockState()):-1;
   concrete.add(solid);
  }
  output.add("flags",flags);output.add("fluids",fluids);output.add("kinds",kinds);output.add("concrete",concrete);
  Files.writeString(Path.of(args[0]),output.toString());
  System.out.println("Exported "+flags.size()+" official states");
 }
}
